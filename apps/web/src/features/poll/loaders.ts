import "server-only";

import { shortUrl } from "@rallly/utils/absolute-url";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { sendsParticipantEmails } from "@/emails/participants";
import { listPollActivity } from "@/features/activity/data";
import { getCalendarDestination } from "@/features/calendars/entry/data";
import { loadEventCalendars } from "@/features/calendars/loaders";
import { loadConferencingOptions } from "@/features/conferencing/loaders";
import {
  listContactGroupIdsByEmail,
  listContactGroups,
} from "@/features/contact/group/data";
import { contactEmailSchema } from "@/features/contact/schema";
import { canUseContacts } from "@/features/contact/utils";
import {
  canUserManagePoll,
  getLastOpenPollActivityAt,
  getPoll,
  getPollCalendarState,
  getPollStatusCounts,
  getPolls,
  getPollWithAvailability,
  listParticipantIdsByToken,
  listPollComments,
  listPollParticipants,
} from "@/features/poll/data";
import { getPollInvitePath } from "@/features/poll/invite/utils";
import type { ParticipantContactGroups } from "@/features/poll/participant/types";
import type { PollStatus } from "@/features/poll/schema";
import type { PollCalendar } from "@/features/poll/types";
import {
  loadActiveSpace,
  loadActiveSpaceContentScope,
} from "@/features/space/loaders";
import { getUser } from "@/features/user/data";
import { getSession, getSessionState } from "@/lib/auth";
import { getPathname } from "@/lib/pathname";
import { buildSafeRedirectUrl } from "@/lib/utils/redirect";

export const loadPolls = cache(
  async ({
    status,
    q,
    member,
    page,
    pageSize,
  }: {
    status?: PollStatus;
    q?: string;
    member?: string;
    page: number;
    pageSize: number;
  }) => {
    const scope = await loadActiveSpaceContentScope();
    return getPolls({ status, q, member, page, pageSize, scope });
  },
);

export const loadPollStatusCounts = cache(async () => {
  const scope = await loadActiveSpaceContentScope();
  return getPollStatusCounts({ scope });
});

export const loadLastOpenPollActivityAt = cache(async () => {
  const scope = await loadActiveSpaceContentScope();
  return getLastOpenPollActivityAt({ scope });
});

export const loadPoll = cache(async (pollId: string) => {
  const scope = await loadActiveSpaceContentScope();
  const poll = await getPoll({ pollId, scope });

  if (!poll) {
    notFound();
  }

  return poll;
});

/**
 * The token from the emailed link is its own proof of scope: no session is
 * consulted, so a forwarded link acts for the response it names.
 */
export const loadParticipantIdsByToken = cache(
  async (pollId: string, token: string) =>
    listParticipantIdsByToken({ pollId, token }),
);

// One read of the poll row per request, shared by availability and details.
const loadPollWithAvailability = cache(async (pollId: string) =>
  getPollWithAvailability({ pollId }),
);

export const loadPollAvailability = cache(async (pollId: string) => {
  const poll = await loadPollWithAvailability(pollId);
  return poll?.availability ?? null;
});

/** See `getPollWithAvailability`. Null when the poll is missing or deleted. */
export const loadGuestPollClaim = cache(async (pollId: string) => {
  const poll = await loadPollWithAvailability(pollId);
  return poll?.guestClaim ?? null;
});

/**
 * The poll's public details, without its responses. Null for a missing,
 * deleted or removed poll.
 */
export const loadPollDetails = cache(async (pollId: string) => {
  const poll = await loadPollWithAvailability(pollId);
  return poll?.details ?? null;
});

/**
 * The poll as its host sees it: every response with its note and edit link,
 * every comment. Access is proven once here, so nothing downstream checks
 * again. The callers decide what a visitor without access sees.
 */
const resolveAdminPoll = cache(async (pollId: string) => {
  const [poll, session] = await Promise.all([
    loadPollDetails(pollId),
    getSession(),
  ]);
  const user = session?.user ?? null;

  if (!poll) {
    return { status: "notFound", user } as const;
  }

  if (!user) {
    return { status: "unauthenticated", user } as const;
  }

  if (!(await canUserManagePoll(user, poll))) {
    return { status: "forbidden", user } as const;
  }

  const [participants, comments] = await Promise.all([
    listPollParticipants({ pollId }),
    listPollComments({ pollId }),
  ]);

  return {
    status: "ok",
    user,
    data: {
      poll,
      // The host gets each response's edit link, the one its confirmation
      // email carried, to hand to a respondent who left no email. Built from
      // the same path so the two can never diverge.
      participants: participants.map(({ token, ...participant }) => ({
        ...participant,
        hidden: false,
        editUrl: shortUrl(getPollInvitePath({ pollId, token })),
      })),
      comments,
      user,
    },
  } as const;
});

/**
 * The title of a poll the current guest session owns, for asking them to log
 * in to manage it. Null for everyone else, so a login link never reveals a
 * poll to a visitor who did not create it.
 */
export const loadOptionalGuestPollTitle = cache(async (pollId: string) => {
  const [poll, session] = await Promise.all([
    loadPollDetails(pollId),
    getSession(),
  ]);
  const user = session?.user;

  if (!poll || !user?.isGuest || !(await canUserManagePoll(user, poll))) {
    return null;
  }

  return poll.title;
});

/**
 * The host's poll for old /poll/[urlId] links, which guests can hold too.
 * Anyone without access lands on the invite page.
 */
export const loadAdminPoll = cache(async (pollId: string) => {
  const result = await resolveAdminPoll(pollId);

  if (result.status === "notFound") {
    notFound();
  }

  if (result.status !== "ok") {
    redirect(`/invite/${pollId}`);
  }

  return result.data;
});

/**
 * The host's poll for the dashboard's /polls/[pollId] pages, which require
 * an account: a visitor who is logged out or a guest goes to the login page
 * and comes back here; a signed-in user who can't manage the poll gets the
 * same 404 as a missing poll, so the page never reveals that it exists.
 */
export const loadManagedPoll = cache(async (pollId: string) => {
  const data = await loadOptionalManagedPoll(pollId);

  if (!data) {
    notFound();
  }

  return data;
});

/** loadManagedPoll, or null instead of a 404. Still redirects to login. */
export const loadOptionalManagedPoll = cache(async (pollId: string) => {
  const [state, result] = await Promise.all([
    getSessionState(),
    resolveAdminPoll(pollId),
  ]);

  // An unreadable session is not "logged out": fail the render so the
  // error boundary offers a retry instead of a login form.
  if (state.status === "error") {
    throw new Error("Failed to read session");
  }

  if (!result.user || result.user.isGuest) {
    redirect(
      buildSafeRedirectUrl({
        destination: "/login",
        returnUrl: await getPathname(),
      }),
    );
  }

  return result.status === "ok" ? result.data : null;
});

/**
 * Who is signed in, when the poll exists but they can't manage it. Null
 * otherwise: a missing poll keeps the plain 404.
 */
export const loadOptionalPollNoAccess = cache(async (pollId: string) => {
  const result = await resolveAdminPoll(pollId);

  if (result.status !== "forbidden") {
    return null;
  }

  return { email: result.user.email };
});

/**
 * The space's contact groups and which of them the poll's participants are
 * in. Null where contacts aren't offered, or the poll is in another space.
 */
export const loadOptionalParticipantContactGroups = cache(
  async (pollId: string): Promise<ParticipantContactGroups | null> => {
    const [{ poll, participants }, space] = await Promise.all([
      loadManagedPoll(pollId),
      loadActiveSpace(),
    ]);

    if (poll.spaceId !== space.id || !canUseContacts(space)) {
      return null;
    }

    const people = participants.flatMap(({ id, email }) => {
      const parsed = contactEmailSchema.safeParse(email);
      return parsed.success ? [{ id, email: parsed.data }] : [];
    });
    const [groups, groupIdsByEmail] = await Promise.all([
      listContactGroups({ spaceId: space.id }),
      listContactGroupIdsByEmail({
        spaceId: space.id,
        emails: people.map(({ email }) => email),
      }),
    ]);

    return {
      groups,
      groupIdsByParticipant: Object.fromEntries(
        people.map(({ id, email }) => [id, groupIdsByEmail.get(email) ?? []]),
      ),
    };
  },
);

// The meeting is minted from the poll owner's account at booking, whoever
// edits the poll, so the form offers what the owner can use.
export const loadPollConferencingOptions = cache(async (pollId: string) => {
  const { poll } = await loadManagedPoll(pollId);
  const owner = poll.userId ? await getUser(poll.userId) : null;
  const host = owner && !owner.isGuest ? owner : null;
  return loadConferencingOptions({ userId: host?.id ?? null });
});

/**
 * What finalizing does, or did, in the poll owner's Google Calendar. The link
 * to the event is only for the owner: nobody else can open it.
 */
export const loadPollCalendar = cache(
  async (pollId: string): Promise<PollCalendar> => {
    const { poll, user } = await loadManagedPoll(pollId);
    const state = await getPollCalendarState({ pollId });
    const entry = state?.scheduledEvent?.calendarEntry;
    // A poll can change hands, but its event stays in the calendar it is in.
    const isOwner = (entry?.userId ?? poll.userId) === user.id;
    const destination =
      state?.userId && state.status !== "scheduled"
        ? await getCalendarDestination({ userId: state.userId })
        : null;
    // Only the owner sees the names of their calendars.
    const { accounts, defaultCalendarId } =
      isOwner && state?.status !== "scheduled"
        ? await loadEventCalendars()
        : { accounts: [], defaultCalendarId: null };
    return {
      isOwner,
      hasDefault: destination !== null,
      accounts,
      defaultCalendarId,
      sendsInvites: sendsParticipantEmails(state?.space),
      event: entry?.failureReason
        ? {
            status: "failed",
            accessRevoked: entry.failureReason === "access_revoked",
          }
        : entry?.status === "created"
          ? { status: "created", url: isOwner ? entry.url : null }
          : null,
    };
  },
);

export const loadPollActivity = cache(
  async (pollId: string, limit?: number) => {
    const [scope] = await Promise.all([
      loadActiveSpaceContentScope(),
      loadPoll(pollId),
    ]);
    return listPollActivity({ pollId, spaceId: scope.spaceId, limit });
  },
);
