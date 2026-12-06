"use server";

import { hasPollAdminAccess } from "@/features/poll/data";
import { getPollSpaceTier } from "@/features/poll/invite/data";
import {
  recordPollInviteOpen,
  revokePollInvite,
  sendPollInvite,
} from "@/features/poll/invite/mutations";
import {
  recordPollInviteOpenSchema,
  revokePollInviteSchema,
  sendPollInviteSchema,
} from "@/features/poll/invite/schema";
import { AppError } from "@/lib/errors/app-error";
import { track } from "@/lib/posthog";
import {
  actionClient,
  authActionClient,
  createRateLimitMiddleware,
} from "@/lib/safe-action/server";

export const sendPollInviteAction = authActionClient
  .metadata({ actionName: "send_poll_invite" })
  // One email per call; the daily recipient cap lives in the mutation.
  .use(createRateLimitMiddleware({ requests: 30, duration: "1 m", by: "user" }))
  .inputSchema(sendPollInviteSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, email } = parsedInput;

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({ code: "NOT_FOUND", message: "Poll not found" });
    }

    // Read before sending: a failure afterwards would report a delivered
    // invite as an error.
    const space = await getPollSpaceTier({ pollId });
    const result = await sendPollInvite({ pollId, userId: ctx.user.id, email });

    if (!result.ok && result.reason === "paymentRequired") {
      throw new AppError({
        code: "PAYMENT_REQUIRED",
        message: "Email invites require a Pro subscription",
      });
    }

    const usage = "usage" in result ? result.usage : null;

    track(
      { id: ctx.user.id, isGuest: false },
      {
        event: "poll_share:invite_send",
        properties: {
          poll_id: pollId,
          ok: result.ok,
          reason: result.ok ? undefined : result.reason,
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
