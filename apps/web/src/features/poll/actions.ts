"use server";

import { refresh } from "next/cache";

import { adoptOrphanedPolls, setPollMuted } from "@/features/poll/mutations";
import { setPollMutedSchema } from "@/features/poll/schema";
import { getActiveSpaceForUser } from "@/features/space/data";
import { AppError } from "@/lib/errors/app-error";
import { identifyGroup, track } from "@/lib/posthog";
import { authActionClient } from "@/lib/safe-action/server";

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
