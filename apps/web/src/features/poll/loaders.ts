import "server-only";

import { shareUrl } from "@rallly/utils/absolute-url";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { listPollActivity } from "@/features/activity/data";
import { getCalendarDestination } from "@/features/calendars/entry/data";
import {
  loadCalendarAccess,
  loadChecksConflicts,
  loadEventCalendars,
} from "@/features/calendars/loaders";
import { loadConferencingOptions } from "@/features/conferencing/loaders";
import {
  listContactGroupIdsByEmail,
  listContactGroups,
} from "@/features/contact/group/data";
import { loadContactScope } from "@/features/contact/loaders";
import { contactEmailSchema } from "@/features/contact/schema";
import {
  canUserManagePoll,
  getLastOpenPollActivityAt,
  getPoll,
  getPollStatusCounts,
  getPolls,
  getPollWithAvailability,
  hasUnassignedPolls,
  listParticipantIdsByToken,
  listPollComments,
  listPollParticipants,
} from "@/features/poll/data";
import { getPollInvitePath, isOptionPast } from "@/features/poll/invite/utils";
import type { ParticipantContactGroups } from "@/features/poll/participant/types";
import type { PollStatus } from "@/features/poll/schema";
import type { PollCalendar } from "@/features/poll/types";
import { listPollEvents } from "@/features/scheduled-event/data";
import { toPollEvents } from "@/features/scheduled-event/utils";
import {
  loadActiveSpace,
  loadActiveSpaceContentScope,
  loadViewerTimeZone,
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

/** Whether the viewer is an admin and the space has polls to assign. */
export const loadHasUnassignedPolls = cache(async () => {
  const space = await loadActiveSpace();
  return space.role === "admin" && hasUnassignedPolls({ spaceId: space.id });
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
        editUrl: shareUrl(getPollInvitePath({ pollId, token })),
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
 * The viewer's contact groups and which of them the poll's participants are
 * in. Null when the poll is in another space.
 */
export const loadOptionalParticipantContactGroups = cache(
  async (pollId: string): Promise<ParticipantContactGroups | null> => {
    const [{ poll, participants }, scope] = await Promise.all([
      loadManagedPoll(pollId),
      loadContactScope(),
    ]);

    if (poll.spaceId !== scope.spaceId) {
      return null;
    }

    const people = participants.flatMap(({ id, email }) => {
      const parsed = contactEmailSchema.safeParse(email);
      return parsed.success ? [{ id, email: parsed.data }] : [];
    });
    const [groups, groupIdsByEmail] = await Promise.all([
      listContactGroups({ scope }),
      listContactGroupIdsByEmail({
        scope,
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

/** The poll's events in the active space, sorted by the viewer's clock. */
export const loadPollEvents = cache(async (pollId: string) => {
  const [{ poll }, space, timeZone] = await Promise.all([
    loadManagedPoll(pollId),
    loadActiveSpace(),
    loadViewerTimeZone(),
  ]);
  const events = await listPollEvents({ pollId: poll.id, spaceId: space.id });
  return toPollEvents({ events, now: new Date(), timeZone });
});

/** The poll's dates that can still be attended, by the viewer's clock. */
export const loadUpcomingPollOptions = cache(async (pollId: string) => {
  const [{ poll }, viewerTimeZone] = await Promise.all([
    loadManagedPoll(pollId),
    loadViewerTimeZone(),
  ]);
  const now = new Date();
  return poll.options.filter(
    (option) =>
      !isOptionPast({
        startTime: option.startTime.toISOString(),
        isDatePoll: option.duration === 0,
        isFloating: poll.floating,
        now,
        viewerTimeZone,
      }),
  );
});

/** What finalizing can do in the poll owner's calendar. */
export const loadPollCalendar = cache(
  async (pollId: string): Promise<PollCalendar> => {
    const { poll, user } = await loadManagedPoll(pollId);
    const isOwner = poll.userId === user.id;
    const canFinalize = poll.status !== "scheduled";
    const canPick = canFinalize && isOwner;
    const [
      settings,
      destination,
      access,
      { accounts, defaultCalendarId },
      checksConflicts,
    ] = await Promise.all([
      loadPollWithAvailability(pollId),
      canFinalize && poll.userId
        ? getCalendarDestination({ userId: poll.userId })
        : null,
      loadCalendarAccess(),
      // Only the owner sees the names of their calendars.
      canPick
        ? loadEventCalendars()
        : { accounts: [], defaultCalendarId: null },
      canPick && loadChecksConflicts(),
    ]);
    return {
      isOwner,
      hasDefault: destination !== null,
      accounts,
      checksConflicts,
      canConnect: canPick && access.calendarEvents && accounts.length === 0,
      defaultCalendarId,
      sendsInvites: settings?.sendsEventInvites ?? true,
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
