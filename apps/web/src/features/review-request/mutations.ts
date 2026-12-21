import "server-only";

import { sendReviewRequestEmail } from "@rallly/emails/templates/review-request";
import { createLogger } from "@rallly/logger";
import { Cause, Clock, Effect } from "effect";
import { getInstanceBranding } from "@/emails/branding";
import { queueEmails } from "@/features/email-queue/mutations";
import {
  QueuedEmailFailed,
  QueuedEmailSkipped,
} from "@/features/email-queue/service";
import {
  DatabaseError,
  fromPrisma,
  Transaction,
  transaction,
} from "@/lib/effect/db";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { track } from "@/lib/posthog";
import {
  reviewRequestEmailDelayMs,
  reviewRequestSender,
  reviewSite,
} from "./constants";
import { countFinalizedPolls, getReviewRequestRecipient } from "./data";
import { getFirstName, isEligibleForReviewRequest } from "./utils";

const logger = createLogger("review-request");

/**
 * Decides whether the user should be asked for a review after finalizing a
 * poll, and if so queues the email and records the ask so it is sent once per
 * user. Never fails: it runs after the poll is already finalized, so a
 * failure here is logged and must not fail the finalize request. The `never`
 * error channel holds that.
 */
export const queueReviewRequest = Effect.fn("reviewRequest.queueReviewRequest")(
  function* ({
    userId,
    participantCount,
  }: {
    userId: string;
    participantCount: number;
  }) {
    if (!isFeatureEnabled("reviewRequests")) {
      return;
    }

    const finalizedPollCount = yield* fromPrisma(() =>
      countFinalizedPolls(userId),
    );

    if (!isEligibleForReviewRequest({ finalizedPollCount, participantCount })) {
      return;
    }

    const nowMs = yield* Clock.currentTimeMillis;
    const queued = yield* transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        // Conditional on the column being unset, so two finalizations racing
        // each other still ask only once.
        const { count } = yield* fromPrisma(() =>
          tx.user.updateMany({
            where: { id: userId, reviewRequestedAt: null },
            data: { reviewRequestedAt: new Date(nowMs) },
          }),
        );
        if (count === 0) {
          return false;
        }
        yield* queueEmails({
          kind: "review_request",
          userId,
          batchId: userId,
          subjectIds: [userId],
          sendAfter: new Date(nowMs + reviewRequestEmailDelayMs),
        });
        return true;
      }),
    );

    if (queued) {
      track(
        { id: userId, isGuest: false },
        {
          event: "review_request:email_queue",
          properties: {
            finalized_poll_count: finalizedPollCount,
            participant_count: participantCount,
          },
        },
      );
    }
  },
  (effect, { userId }) =>
    effect.pipe(
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          const error = Cause.squash(cause);
          logger.error(
            {
              error: error instanceof DatabaseError ? error.cause : error,
              userId,
            },
            "Review request failed",
          );
        }),
      ),
    ),
);

const failWith = (message: string) => () => new QueuedEmailFailed({ message });

/**
 * Sends the review request email queued by `queueReviewRequest`. The subject
 * is the user.
 */
export const sendReviewRequest = Effect.fn("reviewRequest.sendReviewRequest")(
  function* ({ subjectId }: { id: string; subjectId: string }) {
    const user = yield* Effect.tryPromise({
      try: () => getReviewRequestRecipient(subjectId),
      catch: failWith("Failed to load the user"),
    });
    if (!user || user.deletedAt) {
      return yield* new QueuedEmailSkipped({ reason: "User no longer exists" });
    }
    if (user.banned) {
      return yield* new QueuedEmailSkipped({ reason: "User is banned" });
    }

    const branding = yield* Effect.tryPromise({
      try: () => getInstanceBranding(),
      catch: failWith("Failed to load branding"),
    });

    // The mailer logs and swallows transport failures, so its result is what
    // tells a sent email from a failed one.
    const sent = yield* Effect.tryPromise({
      try: () =>
        sendReviewRequestEmail({
          to: user.email,
          locale: user.locale ?? undefined,
          branding,
          from: reviewRequestSender,
          props: {
            firstName: getFirstName(user.name),
            siteName: reviewSite.name,
            reviewUrl: reviewSite.url,
          },
        }),
      catch: failWith("Failed to send the review request email"),
    });
    if (!sent) {
      return yield* new QueuedEmailFailed({ message: "Transport failed" });
    }

    track(
      { id: subjectId, isGuest: false },
      {
        event: "review_request:email_send",
        properties: { destination: "trustpilot" },
      },
    );
  },
);
