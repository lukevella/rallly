import "server-only";
import { prisma } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import * as Sentry from "@sentry/nextjs";
import { Cause, Effect } from "effect";
import {
  countAdoptableOpenPolls,
  reportAdoptionOverLimit,
} from "@/features/poll/limit/mutations";
import { effectiveSpaceMemberWhere } from "@/features/space/member/utils";
import { DatabaseError, fromPrisma } from "@/lib/effect/db";
import { posthog } from "@/lib/posthog";

const logger = createLogger("auth/merge-user");

/**
 * Reports whatever stopped a step to Sentry, as the error the Promise code
 * threw (the driver error, not its `DatabaseError` wrapper), and lets the
 * caller recover. Both steps of a merge swallow their failures: the outcome
 * is the `merged` flag, never a thrown error inside Better-Auth's hook.
 */
const captureFailure = (cause: Cause.Cause<unknown>) =>
  Effect.sync(() => {
    const error = Cause.squash(cause);
    Sentry.captureException(
      error instanceof DatabaseError ? error.cause : error,
    );
  });

const getActiveSpaceForUser = ({ userId }: { userId: string }) =>
  fromPrisma(() =>
    prisma.spaceMember.findFirst({
      where: effectiveSpaceMemberWhere({ userId }),
      select: {
        spaceId: true,
      },
      orderBy: {
        lastSelectedAt: "desc",
      },
    }),
  ).pipe(Effect.map((spaceMember) => spaceMember?.spaceId));

const transferGuestContent = Effect.fn("auth.transferGuestContent")(function* (
  authenticatedUserId: string,
  anonymousUserId: string,
) {
  // Claim event registrations made with the account's own email. A
  // registration's email is its identity (the host's record), so it must
  // not be reassigned to an account that doesn't control that address —
  // only the ones whose email matches follow the user. This is scoped
  // independently of the space because a freshly created account may not
  // have its space provisioned yet.
  const authenticatedUser = yield* fromPrisma(() =>
    prisma.user.findUnique({
      where: { id: authenticatedUserId },
      select: { email: true },
    }),
  );

  const spaceId = yield* getActiveSpaceForUser({
    userId: authenticatedUserId,
  });

  if (!spaceId) {
    // Reached when the guest links into a brand-new account that hasn't
    // been through /setup yet (setup creates the space and adopts these
    // orphaned polls), or when the user's only memberships are
    // ineffective (non-owner rows in hobby spaces). Transfer ownership
    // anyway — the anonymous user is deleted once this returns merged
    // and polls cascade with it — and leave spaceId null.
    logger.info(
      { userId: authenticatedUserId },
      "User has no effective space; migrating guest content without a space",
    );
  }

  const adoptedOpenCount = spaceId
    ? yield* fromPrisma(() =>
        countAdoptableOpenPolls({
          userId: anonymousUserId,
        }),
      )
    : 0;

  // A batch, not an interactive transaction: the interactive form's 5s
  // timeout rolled back merges whose commit landed late, and the guest was
  // then deleted with everything still on it.
  yield* fromPrisma(() =>
    prisma.$transaction([
      ...(authenticatedUser?.email
        ? [
            prisma.scheduledEventInvite.updateMany({
              where: {
                inviteeId: anonymousUserId,
                inviteeEmail: authenticatedUser.email,
              },
              data: {
                inviteeId: authenticatedUserId,
              },
            }),
          ]
        : []),

      // Transfer polls
      prisma.poll.updateMany({
        where: {
          userId: anonymousUserId,
        },
        data: {
          userId: authenticatedUserId,
          ...(spaceId ? { spaceId } : {}),
        },
      }),

      // Transfer participants
      prisma.participant.updateMany({
        where: {
          userId: anonymousUserId,
        },
        data: {
          userId: authenticatedUserId,
        },
      }),

      // Transfer comments
      prisma.comment.updateMany({
        where: {
          userId: anonymousUserId,
        },
        data: {
          userId: authenticatedUserId,
        },
      }),

      // Transfer poll activity actor refs. They are soft references (no
      // FK), so nothing else migrates them; without this the guest's
      // events would point at the anonymous user forever, which is
      // deleted after linking. Account deletion leaves refs inert on
      // purpose — linking is the opposite case: the person still exists.
      prisma.pollActivity.updateMany({
        where: {
          userId: anonymousUserId,
        },
        data: {
          userId: authenticatedUserId,
        },
      }),
    ]),
  );

  return { spaceId, adoptedOpenCount };
});

/**
 * Moves a guest's content onto the account it signed in to. Never fails:
 * a failed transfer returns `merged: false` so Better-Auth's `onLinkAccount`
 * hook keeps the guest (and its content) for support to reassign, and a
 * failed report after a successful transfer is only logged to Sentry.
 */
export const linkAnonymousUser = Effect.fn("auth.linkAnonymousUser")(function* (
  authenticatedUserId: string,
  anonymousUserId: string,
) {
  const transferred = yield* transferGuestContent(
    authenticatedUserId,
    anonymousUserId,
  ).pipe(
    Effect.catchCause((cause) => Effect.as(captureFailure(cause), undefined)),
  );

  if (!transferred) {
    return { merged: false };
  }

  const { spaceId, adoptedOpenCount } = transferred;

  yield* Effect.gen(function* () {
    // Without a space, setup adopts the polls later and reports then.
    if (spaceId) {
      // A Promise mutation on the allowlist in check-feature-structure.mjs; a
      // rejection is a defect carrying the original error for Sentry.
      yield* Effect.promise(() =>
        reportAdoptionOverLimit({
          userId: authenticatedUserId,
          spaceId,
          adoptedOpenCount,
          source: "login",
        }),
      );
    }

    // Merge user identities in PostHog
    posthog()?.capture({
      distinctId: authenticatedUserId,
      event: "$merge_dangerously",
      properties: { alias: anonymousUserId },
    });
  }).pipe(Effect.catchCause(captureFailure));

  return { merged: true };
});
