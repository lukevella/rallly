import "server-only";

import { createHash } from "node:crypto";
import { sendRawEmail } from "@rallly/emails";
import { createLogger } from "@rallly/logger";
import { Cause, Effect } from "effect";
import { after } from "next/server";
import { env } from "@/env";
import { cancelUserSubscriptions } from "@/features/billing/mutations";
import { StripeClient } from "@/features/billing/service";
import { banUser } from "@/features/user/mutations";
import { runEffect } from "@/lib/effect/run";
import { createRatelimit } from "@/lib/rate-limit";
import {
  MODERATION_AI_CALLS_PER_DAY,
  MODERATION_STRIKE_WINDOW,
  MODERATION_STRIKES_BEFORE_BAN,
} from "./constants";
import { classifyContent } from "./service";
import type { ModerationResult } from "./types";
import { containsSuspiciousPatterns } from "./utils";

const logger = createLogger("moderation");

function getBannedDomains(): string[] {
  const csv = env.BANNED_DOMAINS;
  if (!csv) return [];
  return csv
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

function containsBannedDomain(text: string): boolean {
  const domains = getBannedDomains();
  if (domains.length === 0) return false;
  const lower = text.toLowerCase();
  return domains.some((domain) => lower.includes(domain));
}

const safeResult: ModerationResult = {
  verdict: "safe",
  reason: "",
};

// One point per flagged verdict. The limiter is a counter here, not a gate:
// the request that spends the last point is the one that bans.
const strikes = createRatelimit(
  MODERATION_STRIKES_BEFORE_BAN,
  MODERATION_STRIKE_WINDOW,
);

// A user whose poll is blocked submits it again. Only the first flag of the
// same content in the window is a strike, so one wrong verdict cannot ban
// on its own; a scammer rewording still collects one strike per rewrite.
const flaggedContent = createRatelimit(1, MODERATION_STRIKE_WINDOW);

function contentFingerprint(text: string) {
  return createHash("sha256")
    .update(text.toLowerCase().replace(/\s+/g, " ").trim())
    .digest("hex");
}

async function isRepeatFlag(userId: string, text: string) {
  try {
    const seen = await flaggedContent?.limit(
      `moderation-content:${userId}:${contentFingerprint(text)}`,
    );
    return seen ? !seen.success : false;
  } catch (error) {
    // Unknown is not a first flag: a store fault must not count a strike.
    logger.error({ error, userId }, "Could not check for repeated content");
    return null;
  }
}

const aiBudget = createRatelimit(MODERATION_AI_CALLS_PER_DAY, "24 h");

// True when this user may spend another model call today. A store failure
// allows the call: the budget is a cost cap, not a security boundary.
async function withinAiBudget(userId: string) {
  try {
    const budget = await aiBudget?.limit(`moderation-ai:${userId}`);
    return budget?.success ?? true;
  } catch (error) {
    logger.error({ error, userId }, "Could not read moderation AI budget");
    return true;
  }
}

// A banned scammer's next move is a chargeback, which costs more than the
// subscription, so the ban and the cancellation are one step. A Stripe
// failure is logged and never undoes the ban. Shared with the control
// panel's manual ban, which is the same decision made by a person.
export const banUserForAbuse = Effect.fn("moderation.banUserForAbuse")(
  function* ({ userId, reason }: { userId: string; reason: string }) {
    yield* banUser({ userId, reason });
    // Any failure, a Stripe defect included, is logged and never undoes the
    // ban.
    yield* cancelUserSubscriptions({ userId }).pipe(
      Effect.provide(StripeClient.layer),
      Effect.catchCause((cause) =>
        Effect.sync(() =>
          logger.error(
            { error: Cause.squash(cause), userId },
            "User banned but their subscriptions could not be cancelled",
          ),
        ),
      ),
    );
  },
);

// "failed" is not "none": banUser writes the ban flag before it revokes
// sessions and stamps bannedAt, so a failure may leave the user banned.
type StrikeBan = "none" | "applied" | "failed";

const recordStrike = Effect.fnUntraced(function* (
  userId: string,
  text: string,
) {
  const repeat = yield* Effect.promise(() => isRepeatFlag(userId, text));
  if (repeat !== false) {
    return { count: null, ban: "none" as StrikeBan, repeat: repeat === true };
  }
  const strike = yield* Effect.tryPromise(
    async () => (await strikes?.limit(`moderation:${userId}`)) ?? null,
  ).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        // The store is a counter here, not a gate: losing a strike is better
        // than losing the support email that follows.
        logger.error(
          { error: error.cause, userId },
          "Could not record moderation strike",
        );
        return null;
      }),
    ),
  );
  if (!strike) {
    return { count: null, ban: "none" as StrikeBan, repeat: false };
  }
  const count = strike.success
    ? MODERATION_STRIKES_BEFORE_BAN - strike.remainingPoints
    : MODERATION_STRIKES_BEFORE_BAN;
  if (count < MODERATION_STRIKES_BEFORE_BAN) {
    return { count, ban: "none" as StrikeBan, repeat: false };
  }
  logger.warn({ userId, count }, "Moderation strike limit reached, banning");
  // A failed ban must not cost the support email that follows: it reports
  // the failure with the strike count, so support can check and finish it.
  const ban = yield* banUserForAbuse({
    userId,
    reason: `Automatic ban: ${count} pieces of content flagged by moderation within ${MODERATION_STRIKE_WINDOW}`,
  }).pipe(
    Effect.as<StrikeBan>("applied"),
    Effect.catch((error) =>
      Effect.sync(() => {
        logger.error(
          { error: error.cause, userId, count },
          "Strike limit reached but the user could not be banned",
        );
        return "failed" as const;
      }),
    ),
  );
  return { count, ban, repeat: false };
});

/**
 * Moderates content to detect spam, inappropriate content, or abuse
 * Uses a two-layer approach:
 * 1. Pattern-based detection for common spam patterns
 * 2. AI-based moderation for more sophisticated content analysis
 *
 * A flagged verdict always blocks. Paid users are not exempt: the two most
 * recent abuse cases were Pro subscriptions. Flags on distinct content ban
 * the user (see recordStrike); resubmitting the same content does not.
 *
 * The ban and the strike run after the response, through `runEffect`: they
 * are not part of the verdict, so they never appear in this Effect's error
 * channel.
 *
 * @returns Moderation result with verdict and explanation
 */
export const moderateContent = Effect.fn("moderation.moderateContent")(
  function* ({
    userId,
    userEmail,
    content,
  }: {
    userId: string;
    userEmail?: string;
    content: Record<string, string>;
  }): Effect.fn.Return<ModerationResult> {
    // Skip moderation if the feature is disabled in environment
    if (env.MODERATION_ENABLED !== "true") {
      return safeResult;
    }

    // Check if OpenAI API key is available
    if (!env.OPENAI_API_KEY) {
      logger.warn(
        "Content moderation is enabled but OPENAI_API_KEY is not set. AI-based moderation will be skipped.",
      );
      return safeResult;
    }

    const textToModerate = Object.entries(content)
      .filter(([_, value]) => value.trim() !== "")
      .map(([key, value]) => `${key}:\n${value}`)
      .join("\n\n");

    // Check for banned domains — auto-ban the user immediately
    if (containsBannedDomain(textToModerate)) {
      logger.warn({ userId }, "Banned domain detected, banning user");
      after(() =>
        runEffect(
          banUserForAbuse({
            userId,
            reason: "Automatic ban: banned domain detected in content",
          }),
        ),
      );
      return {
        verdict: "flagged",
        reason: "Content contains a banned domain",
      };
    }

    // First check for suspicious patterns (faster)
    const hasSuspiciousPatterns = containsSuspiciousPatterns(textToModerate);

    // If suspicious patterns are found, perform AI moderation
    if (hasSuspiciousPatterns) {
      // Fail closed for suspicious content only: clean content never reaches
      // this branch, so an exhausted budget blocks nothing a legitimate user
      // writes at that volume.
      if (!(yield* Effect.promise(() => withinAiBudget(userId)))) {
        logger.warn(
          { userId },
          "Moderation AI budget exhausted, flagging without a model call",
        );
        return {
          verdict: "flagged",
          reason: `More than ${MODERATION_AI_CALLS_PER_DAY} pieces of suspicious content in 24 hours`,
        };
      }

      logger.info(
        "Suspicious patterns detected, performing AI moderation check",
      );
      const result = yield* Effect.tryPromise(() =>
        classifyContent(textToModerate),
      ).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            logger.error(
              { error: error.cause },
              "Error during AI content moderation",
            );
            return null;
          }),
        ),
      );

      if (!result) {
        return safeResult;
      }

      if (result.verdict === "flagged") {
        logger.warn(
          { userId, verdict: result.verdict, reason: result.reason },
          `Content ${result.verdict} by AI moderation`,
        );
        after(async () => {
          const strike = await runEffect(recordStrike(userId, textToModerate));
          await sendRawEmail({
            to: env.SUPPORT_EMAIL,
            subject:
              strike.ban === "applied"
                ? "User banned after repeated flagged content"
                : strike.ban === "failed"
                  ? "Automatic ban failed after repeated flagged content"
                  : `Content ${result.verdict} by moderation`,
            text: [
              `User ID: ${userId}`,
              `User Email: ${userEmail ?? "unknown"}`,
              `Strike: ${strike.repeat ? "not counted, same content as an earlier flag" : `${strike.count ?? "not counted"} of ${MODERATION_STRIKES_BEFORE_BAN}`}`,
              `Banned: ${
                strike.ban === "applied"
                  ? "Yes"
                  : strike.ban === "failed"
                    ? "Unknown. The automatic ban failed partway and may already be applied; check the user in the control panel before banning by hand"
                    : "No"
              }`,
              `Verdict: ${result.verdict}`,
              `Reason: ${result.reason}`,
              "--------------------------------",
              textToModerate,
            ].join("\n\n"),
          });
        });
      }

      return result;
    }

    return safeResult;
  },
);
