"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { hasPollAdminAccess } from "@/features/poll/data";
import {
  adoptOrphanedPolls,
  claimGuestPoll,
  createPollAsUser,
  deletePoll,
  deletePolls,
  setPollMuted,
  updatePollAsUser,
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

    return createPollAsUser({
      user: ctx.user,
      spaceId: activeSpace?.id ?? null,
      input,
    });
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

    return updatePollAsUser({ user: ctx.user, input });
  });
