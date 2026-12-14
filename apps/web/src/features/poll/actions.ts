"use server";

import { sendNewPollEmail } from "@rallly/emails/templates/new-poll";
import { absoluteUrl, shortUrl } from "@rallly/utils/absolute-url";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getInstanceBranding } from "@/emails/branding";
import {
  getConnectedConferencingProviders,
  parsePollConferencing,
} from "@/features/conferencing/data";
import { moderatedLinkText } from "@/features/conferencing/utils";
import { moderateContent } from "@/features/moderation/mutations";
import { getPollEditState, hasPollAdminAccess } from "@/features/poll/data";
import {
  adoptOrphanedPolls,
  claimGuestPoll,
  createPollFromForm,
  deletePoll,
  deletePolls,
  setPollMuted,
  updatePoll,
} from "@/features/poll/mutations";
import {
  claimGuestPollSchema,
  createPollSchema,
  deletePollSchema,
  deletePollsSchema,
  setPollMutedSchema,
  updatePollSchema,
} from "@/features/poll/schema";
import { isQuickCreateEnabled } from "@/features/quick-create/constants";
import { getActiveSpaceForUser } from "@/features/space/data";
import { createSpaceContentScope } from "@/features/space/utils";
import { AppError } from "@/lib/errors/app-error";
import { identifyGroup, track } from "@/lib/posthog";
import { createRateLimitGuard } from "@/lib/rate-limit";
import {
  anyUserActionClient,
  authActionClient,
  createRateLimitMiddleware,
} from "@/lib/safe-action/server";

export const setPollMutedAction = authActionClient
  .metadata({ actionName: "set_poll_muted" })
  .inputSchema(setPollMutedSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, muted } = parsedInput;

    const result = await setPollMuted({
      pollId,
      userId: ctx.user.id,
      muted,
    });

    if (result.ok) {
      track(ctx.user, {
        event: "poll_notification:mute_update",
        properties: { poll_id: pollId, muted, source: "app" },
        groups: { poll: pollId },
      });
      identifyGroup({
        groupType: "poll",
        groupKey: pollId,
        properties: {
          muted,
        },
      });
    }

    refresh();

    return result;
  });

/**
 * Moves the user's polls that belong to no space into their active space.
 * Only /setup did this before, so an account that joined a team after its
 * guest polls were linked kept them outside every space.
 */
export const adoptOrphanedPollsAction = authActionClient
  .metadata({ actionName: "adopt_orphaned_polls" })
  .action(async ({ ctx }) => {
    const space = await getActiveSpaceForUser(ctx.user.id);

    if (!space) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "No active space",
      });
    }

    await adoptOrphanedPolls({
      userId: ctx.user.id,
      spaceId: space.id,
      source: "poll_page",
    });

    refresh();
  });

/**
 * Adds a guest's poll to the signed in account whose verified email is the
 * poll's recovery email. Checked against the database, not the session.
 */
export const claimGuestPollAction = authActionClient
  .metadata({ actionName: "claim_guest_poll" })
  .inputSchema(claimGuestPollSchema)
  .action(async ({ ctx, parsedInput }) => {
    if (ctx.user.isGuest) {
      return { ok: false as const, reason: "not_claimable" as const };
    }
    if (!ctx.user.emailVerified) {
      return { ok: false as const, reason: "email_not_verified" as const };
    }

    const space = await getActiveSpaceForUser(ctx.user.id);
    if (!space) {
      return { ok: false as const, reason: "no_space" as const };
    }

    const claimed = await claimGuestPoll({
      pollId: parsedInput.pollId,
      userId: ctx.user.id,
      email: ctx.user.email,
      spaceId: space.id,
    });
    if (!claimed) {
      return { ok: false as const, reason: "not_claimable" as const };
    }

    track(ctx.user, {
      event: "poll_recovery:poll_claim",
      properties: { poll_id: parsedInput.pollId },
      groups: { poll: parsedInput.pollId, space: space.id },
    });

    return { ok: true as const };
  });

// Guests own the polls they created outside any space, so they can delete
// them too.
export const deletePollAction = anyUserActionClient
  .metadata({ actionName: "delete_poll" })
  .inputSchema(deletePollSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, redirectTo } = parsedInput;

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not allowed to delete this poll",
      });
    }

    const deleted = await deletePoll({ pollId, userId: ctx.user.id });

    if (deleted) {
      track(ctx.user, {
        event: "poll_delete",
        groups: { poll: pollId },
      });
    }

    // Leaving on the server: the action's response would otherwise re-render
    // the page of the poll that no longer exists.
    if (redirectTo) {
      redirect(redirectTo);
    }

    refresh();
  });

export const deletePollsAction = authActionClient
  .metadata({ actionName: "delete_polls" })
  .inputSchema(deletePollsSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getActiveSpaceForUser(ctx.user.id);

    if (!space) {
      throw new AppError({ code: "NOT_FOUND", message: "No active space" });
    }

    // The active space is shared by every tab, so it can change under a list
    // that is still on screen. "All" names no polls, so without this it would
    // delete the other space's.
    if (parsedInput.spaceId !== space.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const { spaceId: _, ...selection } = parsedInput;
    const result = await deletePolls({
      // What this member can manage, which is also what the list shows
      scope: createSpaceContentScope({ space, userId: ctx.user.id }),
      userId: ctx.user.id,
      selection:
        // The list ignores the member filter where it is hidden
        selection.mode === "all" && !space.shared
          ? { ...selection, member: undefined }
          : selection,
    });

    if (result.ok) {
      track(ctx.user, {
        event: "polls_list:polls_bulk_delete",
        properties: { count: result.count, mode: parsedInput.mode },
        groups: { space: space.id },
      });
      refresh();
    }

    return result;
  });

// Guests create and edit polls only while Quick Create is on.
const pollEditorActionClient = anyUserActionClient.use(
  async ({ ctx, next }) => {
    if (ctx.user.isGuest && !isQuickCreateEnabled) {
      throw new AppError({
        code: "UNAUTHORIZED",
        message: "Login is required",
      });
    }

    return next();
  },
);

// A guest's id is a cookie, so the hourly per-user limit resets with a
// cleared cookie. Only about 700 guests create 4 or more polls in a month,
// so a daily cap of 20 per address touches nobody real and leaves room for
// offices and campuses where many guests share one address. Registered users
// and an unknown address pass through, so unrelated visitors never share one
// bucket.
const guestPollCreationIpGuard = createRateLimitGuard(20, "1 d");

export const createPollAction = pollEditorActionClient
  .metadata({ actionName: "create_poll" })
  .use(createRateLimitMiddleware({ requests: 20, duration: "1 h", by: "user" }))
  .use(async ({ ctx, next }) => {
    if (ctx.user.isGuest && ctx.event.ip) {
      await guestPollCreationIpGuard(
        `create_poll:guest_ip:${ctx.event.ip}`,
        ctx.event,
      );
    }
    return next();
  })
  .inputSchema(createPollSchema)
  .action(async ({ ctx, parsedInput: input }) => {
    const activeSpace = ctx.user.isGuest
      ? null
      : await getActiveSpaceForUser(ctx.user.id);

    if (!ctx.user.isGuest && !activeSpace) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You must be a member of a space to create a poll",
      });
    }

    const moderation = await moderateContent({
      userId: ctx.user.id,
      userEmail: ctx.user.email,
      content: {
        Title: input.title,
        Description: input.description || "",
        Location: input.location || "",
        // The pasted URL goes in with its label so a benign label cannot
        // hide a scam destination from moderation. Only the origin and
        // path: a Zoom join link carries the meeting password in its query.
        Conferencing:
          input.conferencing?.provider === "custom"
            ? `${input.conferencing.label} ${moderatedLinkText(input.conferencing.uri)}`
            : "",
      },
    });

    if (moderation.verdict !== "safe") {
      track(ctx.user, {
        event: "flagged_content",
        properties: {
          action: "create_poll",
          verdict: moderation.verdict,
          reason: moderation.reason,
        },
      });
    }

    if (moderation.verdict === "flagged") {
      return {
        ok: false as const,
        error: { code: "INAPPROPRIATE_CONTENT" as const },
      };
    }

    const location = input.location || undefined;
    const description = input.description || undefined;

    // The form blocks this client-side; the check here covers a stale form
    // after the account was disconnected in another tab. Guests can never
    // hold a connection, so they fail the same way. A pasted link needs
    // no account.
    const conferencing = input.conferencing;
    if (conferencing && conferencing.provider !== "custom") {
      const connected = ctx.user.isGuest
        ? []
        : await getConnectedConferencingProviders(ctx.user.id);
      if (!connected.includes(conferencing.provider)) {
        throw new AppError({
          code: "CONFERENCING_NOT_CONNECTED",
          message: "Conferencing provider is not connected",
        });
      }
    }

    const result = await createPollFromForm({
      userId: ctx.user.id,
      isGuest: ctx.user.isGuest,
      spaceId: activeSpace?.id ?? null,
      input: { ...input, location, description },
    });

    if (!result.ok) {
      return result;
    }

    const { poll, kind, displayTimeZone } = result;

    if (!ctx.user.isGuest) {
      const { email, name, locale } = ctx.user;
      const adminLink = absoluteUrl(`/polls/${poll.id}`);
      const participantLink = shortUrl(`/invite/${poll.id}`);
      after(async () =>
        sendNewPollEmail({
          to: email,
          locale: locale ?? undefined,
          branding: await getInstanceBranding(),
          props: {
            title: poll.title,
            name,
            adminLink,
            participantLink,
          },
        }),
      );
    }

    identifyGroup({
      groupType: "poll",
      groupKey: poll.id,
      properties: {
        name: poll.title,
        status: poll.status,
        created_at: poll.createdAt,
        comment_count: 0,
        option_count: poll.options.length,
        has_location: !!location,
        has_description: !!description,
        timezone: input.timeZone,
        muted: poll.muted,
        kind,
      },
    });

    track(ctx.user, {
      event: "poll_create",
      properties: {
        title: poll.title,
        kind,
        source: "web",
        // A property as well as the group: guest events are personless and
        // PostHog drops their group associations.
        pollId: poll.id,
        optionCount: poll.options.length,
        hasLocation: !!location,
        hasConferencing: !!conferencing,
        conferencingProvider: conferencing?.provider ?? null,
        hasDescription: !!description,
        timezone: input.timeZone,
        displayTimeZone,
        disableComments: poll.disableComments,
        allowTentativeVotes: poll.allowTentativeVotes,
        hideParticipants: poll.hideParticipants,
        hideScores: poll.hideScores,
        requireParticipantEmail: poll.requireParticipantEmail,
        isGuest: ctx.user.isGuest,
        hasRecoveryEmail: !!poll.recoveryEmail,
      },
      groups: {
        poll: poll.id,
        ...(poll.spaceId ? { space: poll.spaceId } : {}),
      },
    });

    return { ok: true as const, data: { id: poll.id } };
  });

export const updatePollAction = pollEditorActionClient
  .metadata({ actionName: "update_poll" })
  .use(createRateLimitMiddleware({ requests: 10, duration: "1 m", by: "user" }))
  .inputSchema(updatePollSchema)
  .action(async ({ ctx, parsedInput: input }) => {
    const { pollId } = input;

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You do not have permission to update this poll",
      });
    }

    const current = await getPollEditState(pollId);

    if (!current) {
      throw new AppError({ code: "NOT_FOUND", message: "Poll not found" });
    }

    // The booked event holds its own copy of the poll's details, so an edit
    // after booking would never reach it.
    if (current.status === "scheduled") {
      return {
        ok: false as const,
        error: { code: "POLL_SCHEDULED" as const },
      };
    }

    // The meeting is minted from the owner's account at booking, whoever
    // edits. Checked only when the provider changes, so an unrelated edit
    // still saves after the owner disconnects.
    const conferencing = input.conferencing;
    const priorConferencing = parsePollConferencing(current.conferencing, {
      pollId,
    });
    if (
      conferencing &&
      conferencing.provider !== "custom" &&
      conferencing.provider !== priorConferencing?.provider
    ) {
      const connected = current.userId
        ? await getConnectedConferencingProviders(current.userId)
        : [];
      if (!connected.includes(conferencing.provider)) {
        throw new AppError({
          code: "CONFERENCING_NOT_CONNECTED",
          message: "Conferencing provider is not connected",
        });
      }
    }

    const moderation = await moderateContent({
      userId: ctx.user.id,
      userEmail: ctx.user.email,
      content: {
        Title: input.title || "",
        Description: input.description || "",
        Location: input.location || "",
        Conferencing:
          conferencing?.provider === "custom"
            ? `${conferencing.label} ${moderatedLinkText(conferencing.uri)}`
            : "",
      },
    });

    if (moderation.verdict !== "safe") {
      track(ctx.user, {
        event: "flagged_content",
        properties: {
          action: "update_poll",
          verdict: moderation.verdict,
          reason: moderation.reason,
        },
      });
    }

    if (moderation.verdict === "flagged") {
      return {
        ok: false as const,
        error: { code: "INAPPROPRIATE_CONTENT" as const },
      };
    }

    const result = await updatePoll({ userId: ctx.user.id, input });

    if (!result) {
      throw new AppError({ code: "NOT_FOUND", message: "Poll not found" });
    }

    if (!result.ok) {
      return result;
    }

    const { poll: updatedPoll, savedRequireEmail } = result;

    identifyGroup({
      groupType: "poll",
      groupKey: pollId,
      properties: {
        name: updatedPoll.title,
        status: updatedPoll.status,
        kind: updatedPoll.kind,
        created_at: updatedPoll.createdAt,
        comment_count: updatedPoll._count.comments,
        option_count: updatedPoll._count.options,
        has_location: !!updatedPoll.location,
        has_description: !!updatedPoll.description,
        timezone: updatedPoll.timeZone,
        muted: updatedPoll.muted,
      },
    });

    // Track specific poll update events based on what was changed
    const hasDetailsUpdate =
      input.title !== undefined ||
      input.location !== undefined ||
      input.description !== undefined;
    const hasOptionsUpdate =
      (input.optionsToDelete && input.optionsToDelete.length > 0) ||
      (input.optionsToAdd && input.optionsToAdd.length > 0);
    const hasSettingsUpdate =
      input.timeZone !== undefined ||
      input.displayTimeZone !== undefined ||
      input.hideParticipants !== undefined ||
      input.disableComments !== undefined ||
      input.allowTentativeVotes !== undefined ||
      input.hideScores !== undefined ||
      input.requireParticipantEmail !== undefined;

    if (hasDetailsUpdate) {
      track(ctx.user, {
        event: "poll_update_details",
        properties: {
          title: updatedPoll.title,
          has_location: !!updatedPoll.location,
          has_description: !!updatedPoll.description,
          is_guest: ctx.user.isGuest,
        },
        groups: {
          poll: pollId,
        },
      });
    }

    if (hasOptionsUpdate) {
      track(ctx.user, {
        event: "poll_update_options",
        properties: {
          option_count: updatedPoll._count.options,
        },
        groups: {
          poll: pollId,
        },
      });
    }

    if (hasSettingsUpdate) {
      track(ctx.user, {
        event: "poll_update_settings",
        properties: {
          disable_comments: !!updatedPoll.disableComments,
          allow_tentative_votes: !!updatedPoll.allowTentativeVotes,
          hide_participants: !!updatedPoll.hideParticipants,
          hide_scores: !!updatedPoll.hideScores,
          require_participant_email: !!updatedPoll.requireParticipantEmail,
        },
        groups: {
          poll: pollId,
        },
      });
    }

    if (savedRequireEmail !== undefined) {
      track(ctx.user, {
        event: "poll_settings:require_email_change",
        properties: {
          poll_id: pollId,
          value: savedRequireEmail,
          tier: updatedPoll.space?.tier,
        },
        groups: {
          poll: pollId,
        },
      });
    }

    return { ok: true as const };
  });
