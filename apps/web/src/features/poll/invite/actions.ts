"use server";

import { refresh } from "next/cache";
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
import type { InviteeSource } from "@/features/poll/invite/types";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { track } from "@/lib/posthog";
import {
  actionClient,
  authActionClient,
  createRateLimitMiddleware,
} from "@/lib/safe-action/server";

/** The value they all share, "mixed" when they differ, undefined when empty. */
function sameOrMixed(values: string[]) {
  return new Set(values).size > 1 ? "mixed" : values[0];
}

export const sendPollInvitesAction = authActionClient
  .metadata({ actionName: "send_poll_invites" })
  // How many people can be invited is capped in the mutation.
  .use(createRateLimitMiddleware({ requests: 30, duration: "1 m", by: "user" }))
  .inputSchema(sendPollInvitesSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, invitees, hasSuggestions } = parsedInput;

    if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
      throw new AppError({ code: "NOT_FOUND", message: "Poll not found" });
    }

    // Read before sending: a failure afterwards would report delivered
    // invites as an error.
    const space = await getPollSpaceTier({ pollId });
    const result = await runEffect(
      sendPollInvites({
        pollId,
        userId: ctx.user.id,
        invitees,
      }),
    );

    const usage = "usage" in result ? result.usage : null;

    const results = result.ok ? result.results : [];
    const sentEmails = new Set(
      results.filter(({ reason }) => reason === null).map(({ email }) => email),
    );
    const countSentFrom = (from: InviteeSource) =>
      invitees.filter(
        ({ email, source }) => source === from && sentEmails.has(email),
      ).length;
    const failureReasons = result.ok
      ? results.flatMap(({ reason }) => reason ?? [])
      : [result.reason];

    // One event per send, however many people it invites. Sum `sent_count` to
    // count invites.
    track(
      { id: ctx.user.id, isGuest: false },
      {
        event: "poll_share:invite_send",
        properties: {
          poll_id: pollId,
          ok: sentEmails.size > 0,
          // Also set when only some of the batch failed.
          reason: sameOrMixed(failureReasons),
          source: sameOrMixed(invitees.map(({ source }) => source)),
          batch_size: invitees.length,
          sent_count: sentEmails.size,
          csv_sent_count: countSentFrom("csv"),
          past_invitee_sent_count: countSentFrom("past_invitee"),
          past_participant_sent_count: countSentFrom("past_participant"),
          contact_sent_count: countSentFrom("contact"),
          contact_group_sent_count: countSentFrom("contact_group"),
          // First time senders have no one to suggest, so usage is only
          // meaningful among those who do.
          has_suggestions: hasSuggestions,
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

    const result = await runEffect(
      revokePollInvite({
        pollId,
        inviteId,
        userId: ctx.user.id,
      }),
    );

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

    refresh();

    return result;
  });

// Public: invitees are not users, and the token from the emailed link is the
// credential. The mutation ignores tokens it does not recognise.
export const recordPollInviteOpenAction = actionClient
  .metadata({ actionName: "record_poll_invite_open" })
  .inputSchema(recordPollInviteOpenSchema)
  .action(async ({ parsedInput }) => {
    await runEffect(recordPollInviteOpen(parsedInput));
  });
