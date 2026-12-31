"use server";

import { subject } from "@casl/ability";
import { Effect, Layer } from "effect";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { CalendarEvents } from "@/features/calendars/entry/service";
import { ConferencingMeetings } from "@/features/conferencing/service";
import { EmailBudgetStore } from "@/features/email-budget/service";
import { ContentClassifier } from "@/features/moderation/service";
import { hasPollAdminAccess } from "@/features/poll/data";
import {
  adoptOrphanedPolls,
  assignPoll,
  claimGuestPoll,
  closeManagedPoll,
  createPollAsUser,
  deletePoll,
  deletePolls,
  duplicatePoll,
  limitPollCreation,
  limitPollUpdate,
  reopenPoll,
  sendPollCreatedEmail,
  setPollMuted,
  updatePollAsUser,
} from "@/features/poll/mutations";
import { schedulePoll } from "@/features/poll/schedule/mutations";
import {
  assignPollSchema,
  bookPollSchema,
  claimGuestPollSchema,
  closePollSchema,
  createPollSchema,
  deletePollSchema,
  deletePollsSchema,
  duplicatePollSchema,
  reopenPollSchema,
  setPollMutedSchema,
  updatePollSchema,
} from "@/features/poll/schema";
import { isQuickCreateEnabled } from "@/features/quick-create/constants";
import { queueReviewRequest } from "@/features/review-request/mutations";
import { getActiveSpaceForUser } from "@/features/space/data";
import { defineAbilityForMember } from "@/features/space/member/ability";
import { createSpaceContentScope } from "@/features/space/utils";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { identifyGroup, track } from "@/lib/posthog";
import {
  anyUserActionClient,
  authActionClient,
} from "@/lib/safe-action/server";
import { UNASSIGNED_MEMBER } from "@/lib/tenant-scope";

/**
 * The poll mutations' refusals that go to the safe-action error handler, as
 * the `AppError`s they threw before the mutations moved to Effect.
 */
const pollNotFound = () =>
  Effect.fail(new AppError({ code: "NOT_FOUND", message: "Poll not found" }));
const pollChanged = () =>
  Effect.fail(
    new AppError({
      code: "POLL_CHANGED",
      message: "The poll was changed since the user saw it",
    }),
  );
const conferencingNotConnected = () =>
  Effect.fail(
    new AppError({
      code: "CONFERENCING_NOT_CONNECTED",
      message: "Conferencing provider is not connected",
    }),
  );
// The user left the space after the action read it.
const notSpaceMember = () =>
  Effect.fail(
    new AppError({
      code: "FORBIDDEN",
      message: "You are not a member of this space",
    }),
  );
const pollRateLimited = () =>
  Effect.fail(
    new AppError({
      code: "TOO_MANY_REQUESTS",
      message: "You are making too many requests.",
    }),
  );

export const setPollMutedAction = authActionClient
  .metadata({ actionName: "set_poll_muted" })
  .inputSchema(setPollMutedSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, muted } = parsedInput;

    const result = await runEffect(
      setPollMuted({
        pollId,
        userId: ctx.user.id,
        muted,
      }),
    );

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

    await runEffect(
      adoptOrphanedPolls({
        userId: ctx.user.id,
        spaceId: space.id,
        source: "poll_page",
      }),
    );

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

    const claimed = await runEffect(
      claimGuestPoll({
        pollId: parsedInput.pollId,
        userId: ctx.user.id,
        email: ctx.user.email,
        spaceId: space.id,
      }),
    );
    if (!claimed) {
      refresh();
      return { ok: false as const, reason: "not_claimable" as const };
    }

    track(ctx.user, {
      event: "poll_recovery:poll_claim",
      properties: { poll_id: parsedInput.pollId },
      groups: { poll: parsedInput.pollId, space: space.id },
    });

    refresh();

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

    const deleted = await runEffect(
      deletePoll({ pollId, userId: ctx.user.id }),
    );

    if (deleted) {
      track(ctx.user, {
        event: "poll_delete",
        groups: { poll: pollId },
      });
    }

    // Before the redirect: it marks the response as revalidated, so the client
    // drops the router cache and renders the destination fresh instead of
    // reusing a list that still holds this poll.
    refresh();

    // Leaving on the server: the action's response would otherwise re-render
    // the page of the poll that no longer exists.
    if (redirectTo) {
      redirect(redirectTo);
    }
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
    const result = await runEffect(
      deletePolls({
        // What this member can manage, which is also what the list shows
        scope: createSpaceContentScope({ space, userId: ctx.user.id }),
        userId: ctx.user.id,
        selection:
          // The list ignores a member where that filter is hidden
          selection.mode === "all" &&
          !space.shared &&
          selection.member !== UNASSIGNED_MEMBER
            ? { ...selection, member: undefined }
            : selection,
      }),
    );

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

export const createPollAction = pollEditorActionClient
  .metadata({ actionName: "create_poll" })
  .use(async ({ ctx, next }) => {
    await runEffect(
      limitPollCreation({
        userId: ctx.user.id,
        isGuest: ctx.user.isGuest,
        ip: ctx.event.ip,
        event: ctx.event,
      }).pipe(Effect.catchTag("PollRateLimitedError", pollRateLimited)),
    );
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

    const result = await runEffect(
      createPollAsUser({
        user: ctx.user,
        spaceId: activeSpace?.id ?? null,
        input,
      }).pipe(
        Effect.catchTags({
          ConferencingNotConnectedError: conferencingNotConnected,
          NotSpaceMemberError: notSpaceMember,
        }),
        Effect.provide(ContentClassifier.layer),
      ),
    );

    if (!result.ok) {
      return result;
    }

    if (!ctx.user.isGuest) {
      const { id: userId, locale } = ctx.user;
      after(() =>
        runEffect(
          sendPollCreatedEmail({
            userId,
            locale,
            pollId: result.data.id,
            title: result.title,
          }),
        ),
      );
    }

    // The poll list and the open poll count may be in the router's cache.
    refresh();

    return { ok: true as const, data: result.data };
  });

export const updatePollAction = pollEditorActionClient
  .metadata({ actionName: "update_poll" })
  .use(async ({ ctx, next }) => {
    await runEffect(
      limitPollUpdate({ userId: ctx.user.id, event: ctx.event }).pipe(
        Effect.catchTag("PollRateLimitedError", pollRateLimited),
      ),
    );
    return next();
  })
  .inputSchema(updatePollSchema)
  .action(async ({ ctx, parsedInput: input }) => {
    const { pollId } = input;

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You do not have permission to update this poll",
      });
    }

    return runEffect(
      updatePollAsUser({ user: ctx.user, input }).pipe(
        Effect.catchTags({
          PollNotFoundError: pollNotFound,
          ConferencingNotConnectedError: conferencingNotConnected,
        }),
        Effect.provide(ContentClassifier.layer),
      ),
    );
  });

// Guests manage the polls they created with Quick Create, so they can close
// them too while it is enabled.
export const closePollAction = anyUserActionClient
  .metadata({ actionName: "close_poll" })
  .inputSchema(closePollSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId } = parsedInput;

    if (ctx.user.isGuest && !isQuickCreateEnabled) {
      throw new AppError({
        code: "UNAUTHORIZED",
        message: "Login is required",
      });
    }

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not allowed to close this poll",
      });
    }

    await runEffect(closeManagedPoll({ pollId, userId: ctx.user.id }));

    track(ctx.user, {
      event: "poll_close",
      groups: { poll: pollId },
    });

    refresh();
  });

export const assignPollAction = authActionClient
  .metadata({ actionName: "assign_poll" })
  .inputSchema(assignPollSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, userId, currentUserId, redirectTo } = parsedInput;
    const space = await getActiveSpaceForUser(ctx.user.id);

    // The mutation compares the owner again, so a wrong one changes nothing
    if (
      !space ||
      defineAbilityForMember({ user: ctx.user, space }).cannot(
        "assign",
        subject("Poll", { spaceId: space.id, userId: currentUserId }),
      )
    ) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not allowed to assign this poll",
      });
    }

    const result = await runEffect(
      assignPoll({
        pollId,
        spaceId: space.id,
        fromUserId: currentUserId,
        toUserId: userId,
        actorId: ctx.user.id,
      }).pipe(
        Effect.as({ ok: true } as const),
        Effect.catchTags({
          PollOwnerChangedError: () =>
            Effect.succeed({ ok: false, reason: "ownerChanged" } as const),
          NotSpaceMemberError: () =>
            Effect.succeed({ ok: false, reason: "memberUnavailable" } as const),
        }),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "poll_assign",
        properties: { to_self: userId === ctx.user.id },
        groups: { poll: pollId },
      });
    }

    refresh();

    // Someone else's poll is out of reach while collaboration is off. Leaving
    // on the server, as after a delete: the response would otherwise render
    // the page of a poll the user can no longer open.
    if (result.ok && redirectTo && !space.shared && userId !== ctx.user.id) {
      redirect(redirectTo);
    }

    return result;
  });

export const reopenPollAction = authActionClient
  .metadata({ actionName: "reopen_poll" })
  .inputSchema(reopenPollSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, eventId } = parsedInput;

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not allowed to reopen this poll",
      });
    }

    const result = await runEffect(
      reopenPoll({
        pollId,
        eventId,
        user: ctx.user,
      }).pipe(
        Effect.catchTag("PollChangedError", pollChanged),
        Effect.provide(CalendarEvents.layer),
      ),
    );

    if (!result.ok) {
      return result;
    }

    track(ctx.user, {
      event: "poll_reopen",
      properties: {
        canceled_event: result.canceledEventId !== null,
      },
      groups: { poll: pollId },
    });

    refresh();

    return {
      ok: true as const,
      notificationsFailed: result.notificationsFailed,
    };
  });

export const bookPollAction = authActionClient
  .metadata({ actionName: "book_poll" })
  .inputSchema(bookPollSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, optionId, notify, showGuestList, calendarId } = parsedInput;

    if (!(await getActiveSpaceForUser(ctx.user.id))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "No active space found",
      });
    }

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not allowed to book a date for this poll",
      });
    }

    const result = await runEffect(
      schedulePoll({
        pollId,
        optionId,
        userId: ctx.user.id,
        notify,
        showGuestList,
        calendarId,
        source: "app",
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            EmailBudgetStore.layer,
            CalendarEvents.layer,
            ConferencingMeetings.layer,
          ),
        ),
      ),
    );

    if (!result.ok) {
      switch (result.reason) {
        case "notFound":
          throw new AppError({ code: "NOT_FOUND", message: "Poll not found" });
        case "optionNotFound":
          // The option was removed elsewhere; show the ones that are left.
          refresh();
          throw new AppError({
            code: "NOT_FOUND",
            message: "Option not found",
          });
        // A stale page: another member booked it, a participant left, or its
        // organizer did.
        // The dialog says it failed; nothing here is a server fault.
        case "alreadyScheduled":
        case "unassigned":
        case "unknownParticipants":
          refresh();
          return { ok: false as const, reason: result.reason };
        case "conferencingFailed":
          throw new AppError({ code: result.code, message: result.message });
      }
    }

    await runEffect(
      queueReviewRequest({
        userId: ctx.user.id,
        participantCount: result.participantCount,
      }),
    );

    refresh();

    return {
      ok: true as const,
      skippedNotifications: result.skippedNotifications,
      calendarEvent: result.calendarEvent,
    };
  });

export const duplicatePollAction = authActionClient
  .metadata({ actionName: "duplicate_poll" })
  .inputSchema(duplicatePollSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, newTitle } = parsedInput;

    const space = await getActiveSpaceForUser(ctx.user.id);
    if (!space) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "No active space found",
      });
    }

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You are not allowed to duplicate this poll",
      });
    }

    const result = await runEffect(
      duplicatePoll({
        pollId,
        title: newTitle,
        userId: ctx.user.id,
        activeSpaceTier: space.tier,
      }).pipe(Effect.catchTag("NotSpaceMemberError", notSpaceMember)),
    );

    if (result.ok) {
      refresh();
      return result;
    }

    const { error } = result;
    if (error.code === "NOT_FOUND") {
      throw new AppError({ code: "NOT_FOUND", message: "Poll not found" });
    }
    if (error.code === "PAYMENT_REQUIRED") {
      throw new AppError({
        code: "PAYMENT_REQUIRED",
        message:
          "You must have an active paid subscription to perform this action",
      });
    }

    return { ok: false as const, error };
  });
