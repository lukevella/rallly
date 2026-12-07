"use server";

import { hasPollAdminAccess } from "@/features/poll/data";
import { getPollSpaceTier } from "@/features/poll/invite/data";
import {
  recordPollInviteOpen,
  revokePollInvite,
  sendPollInvites,
} from "@/features/poll/invite/mutations";
import {
  recordPollInviteOpenSchema,
  revokePollInviteSchema,
  sendPollInvitesSchema,
} from "@/features/poll/invite/schema";
import { AppError } from "@/lib/errors/app-error";
import { track } from "@/lib/posthog";
import {
  actionClient,
  authActionClient,
  createRateLimitMiddleware,
} from "@/lib/safe-action/server";

export const sendPollInvitesAction = authActionClient
  .metadata({ actionName: "send_poll_invites" })
  // How many people can be invited is capped in the mutation.
  .use(createRateLimitMiddleware({ requests: 30, duration: "1 m", by: "user" }))
  .inputSchema(sendPollInvitesSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, invitees } = parsedInput;

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({ code: "NOT_FOUND", message: "Poll not found" });
    }

    // Read before sending: a failure afterwards would report delivered
    // invites as an error.
    const space = await getPollSpaceTier({ pollId });
    const result = await sendPollInvites({
      pollId,
      userId: ctx.user.id,
      invitees,
    });

    const usage = "usage" in result ? result.usage : null;

    // One event per invite, so counts stay comparable whatever the batch
    // size. A refused batch sent nothing and is one event.
    const sources = new Map(
      invitees.map(({ email, source }) => [email, source]),
    );
    const batchSources = new Set(sources.values());
    const outcomes = result.ok
      ? result.results.map(({ email, reason }) => ({
          reason,
          source: sources.get(email),
        }))
      : [
          {
            reason: result.reason,
            source: batchSources.size > 1 ? "mixed" : [...batchSources][0],
          },
        ];
    for (const { reason, source } of outcomes) {
      track(
        { id: ctx.user.id, isGuest: false },
        {
          event: "poll_share:invite_send",
          properties: {
            poll_id: pollId,
            ok: reason === null,
            reason: reason ?? undefined,
            source,
            batch_size: invitees.length,
            tier: space?.tier === "pro" ? "pro" : "free",
            // Only where the free allowance applies.
            allowance_used: usage?.used,
            allowance_limit: usage?.limit,
          },
          groups: {
            poll: pollId,
            ...(space ? { space: space.spaceId } : {}),
          },
        },
      );
    }

    if (!result.ok && result.reason === "paymentRequired") {
      throw new AppError({
        code: "PAYMENT_REQUIRED",
        message: "Email invites require a Pro subscription",
      });
    }

    return result;
  });

export const revokePollInviteAction = authActionClient
  .metadata({ actionName: "revoke_poll_invite" })
  .inputSchema(revokePollInviteSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, inviteId } = parsedInput;

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({ code: "NOT_FOUND", message: "Poll not found" });
    }

    const result = await revokePollInvite({
      pollId,
      inviteId,
      userId: ctx.user.id,
    });

    track(
      { id: ctx.user.id, isGuest: false },
      {
        event: "poll_share:invite_revoke",
        properties: {
          poll_id: pollId,
          ok: result.ok,
          reason: result.ok ? undefined : result.reason,
        },
        groups: { poll: pollId },
      },
    );

    return result;
  });

// Public: invitees are not users, and the token from the emailed link is the
// credential. The mutation ignores tokens it does not recognise.
export const recordPollInviteOpenAction = actionClient
  .metadata({ actionName: "record_poll_invite_open" })
  .inputSchema(recordPollInviteOpenSchema)
  .action(async ({ parsedInput }) => {
    await recordPollInviteOpen(parsedInput);
  });
