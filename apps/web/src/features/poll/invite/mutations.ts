import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { sendPollInviteEmail } from "@rallly/emails/templates/poll-invite";
import { createLogger } from "@rallly/logger";
import { shortUrl } from "@rallly/utils/absolute-url";
import { generateAccessToken } from "@rallly/utils/nanoid";
import { Cause, Clock, Data, Effect, Schedule } from "effect";
import { getInstanceBranding, getSpaceBranding } from "@/emails/branding";
import { sendsParticipantEmails } from "@/emails/participants";
import { recordPollActivities } from "@/features/activity/mutations";
import { startOfUtcMonth } from "@/features/api-keys/quota/utils";
import { resolveSpaceTier } from "@/features/billing/utils";
import {
  EMAIL_INVITE_BATCH_CONCURRENCY,
  MAX_EMAIL_INVITES_PER_DAY,
} from "@/features/poll/invite/constants";
import {
  countEmailInvitesSentToday,
  countUninvitedEmails,
  getFreeEmailInviteUsageCount,
} from "@/features/poll/invite/data";
import type {
  EmailInviteUsage,
  PollInvitee,
} from "@/features/poll/invite/types";
import {
  getEmailInviteLimit,
  getPollInvitePath,
  toEmailInviteUsage,
} from "@/features/poll/invite/utils";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { scheduleWebhookDispatch } from "@/features/webhook/mutations";
import type { Database, DatabaseError } from "@/lib/effect/db";
import { fromPrisma, Transaction, transaction } from "@/lib/effect/db";

const logger = createLogger("poll/invite/mutations");

// Fail the invite's transaction so it rolls back, then folded into the result.
class InviteClaimedElsewhere extends Data.TaggedError(
  "InviteClaimedElsewhere",
) {}
class FreeLimitReached extends Data.TaggedError("FreeLimitReached") {}
class DailyLimitReached extends Data.TaggedError("DailyLimitReached") {}

/**
 * The invite email was not delivered: the send threw, or the mail transport
 * refused it (the mailer logs that and resolves `false`). Folded into
 * `sendFailed`.
 */
class PollInviteEmailError extends Data.TaggedError("PollInviteEmailError")<{
  cause: unknown;
}> {}

function toPeriodDate(period: Date) {
  return period.toISOString().slice(0, 10);
}

/**
 * Counts one invite against the space's month. A limit is shared by all the
 * owner's free spaces, so the check holds a lock on the owner until the
 * transaction ends: concurrent sends can never exceed it.
 * Returns the count the limit applies to, or null when it is already reached.
 */
const reserveEmailInviteSlot = Effect.fnUntraced(function* ({
  spaceId,
  ownerId,
  period,
  limit,
}: {
  spaceId: string;
  ownerId: string;
  period: Date;
  limit: number | null;
}) {
  const tx = yield* Transaction;

  let pooled: number | null = null;
  if (limit !== null) {
    // $executeRaw because Prisma can't deserialize the void the lock returns.
    yield* fromPrisma(
      () =>
        tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`email_invites:${ownerId}`}))`,
    );
    pooled = yield* fromPrisma(() =>
      getFreeEmailInviteUsageCount({ db: tx, ownerId }),
    );
    if (pooled >= limit) {
      return null;
    }
  }
  const rows = yield* fromPrisma(
    () => tx.$queryRaw<{ count: number }[]>`
    INSERT INTO space_usage (space_id, resource, period, count, updated_at)
    VALUES (${spaceId}, 'email_invite', ${toPeriodDate(period)}::date, 1, NOW())
    ON CONFLICT (space_id, resource, period) DO UPDATE
    SET count = space_usage.count + 1, updated_at = NOW()
    RETURNING count
  `,
  );
  return pooled === null ? rows[0].count : pooled + 1;
});

/**
 * Gives back a slot for an invite that was never delivered, in the month it
 * was reserved in.
 */
const releaseEmailInviteSlot = Effect.fnUntraced(function* ({
  spaceId,
  period,
}: {
  spaceId: string;
  period: Date;
}) {
  const tx = yield* Transaction;

  yield* fromPrisma(
    () => tx.$executeRaw`
    UPDATE space_usage
    SET count = GREATEST(count - 1, 0), updated_at = NOW()
    WHERE space_id = ${spaceId}
      AND resource = 'email_invite'
      AND period = ${toPeriodDate(period)}::date
  `,
  );
});

type SentPollInvite = {
  id: string;
  email: string;
  name: string | null;
  inviteUrl: string;
  createdAt: Date;
};

export type SendPollInviteResult =
  | {
      ok: true;
      invite: SentPollInvite;
      /** The allowance after this send; null when there is no limit. */
      usage: EmailInviteUsage | null;
    }
  | {
      ok: false;
      reason:
        | "notFound"
        | "pollClosed"
        | "paymentRequired"
        | "dailyLimit"
        | "alreadyResponded"
        | "alreadyInvited"
        | "sendFailed";
    }
  | {
      ok: false;
      /**
       * The email was not sent and the invite could not be removed either:
       * it stays pending with a link nobody received.
       */
      reason: "sendFailedInviteKept";
      inviteId: string;
    }
  | {
      ok: false;
      reason: "freeLimit";
      /** The allowance as it stands: all of it used. */
      usage: EmailInviteUsage | null;
    };

export const sendPollInvite = Effect.fn("pollInvite.sendPollInvite")(
  function* ({
    pollId,
    userId,
    email,
    name = null,
    spaceId: scopeSpaceId,
  }: {
    pollId: string;
    userId: string;
    email: string;
    /** Prefills the invitee's response. */
    name?: string | null;
    /** Restricts the poll to a space, for callers whose proof is the space (API keys). */
    spaceId?: AuthorizedSpaceId;
  }): Effect.fn.Return<SendPollInviteResult, DatabaseError, Database> {
    const [poll, sender] = yield* Effect.all(
      [
        fromPrisma(() =>
          prisma.poll.findFirst({
            where: {
              id: pollId,
              deleted: false,
              ...(scopeSpaceId ? { spaceId: scopeSpaceId } : {}),
            },
            select: {
              title: true,
              status: true,
              spaceId: true,
              space: {
                select: {
                  ownerId: true,
                  tier: true,
                  showBranding: true,
                  hideAttribution: true,
                  primaryColor: true,
                  image: true,
                  selfManagedParticipantEmails: true,
                },
              },
            },
          }),
        ),
        fromPrisma(() =>
          prisma.user.findUnique({
            where: { id: userId },
            select: { name: true, email: true, locale: true },
          }),
        ),
      ],
      { concurrency: "unbounded" },
    );

    if (!poll || !sender) {
      return { ok: false, reason: "notFound" };
    }

    if (poll.status !== "open") {
      return { ok: false, reason: "pollClosed" };
    }

    const inviteLimit = getEmailInviteLimit({
      tier: resolveSpaceTier(poll.space?.tier ?? "hobby"),
    });

    // The allowance belongs to the space's owner, so a capped poll without a
    // space has nothing to draw from.
    if (inviteLimit !== null && !poll.spaceId) {
      return { ok: false, reason: "paymentRequired" };
    }

    // Both limits guard the reputation of the address Rallly sends from, so a
    // space that delivers its own invites is held to neither.
    const sendsEmail = sendsParticipantEmails(poll.space);

    // Counted against the sender, not the poll owner, so a co-member on a
    // shared space poll spends their own quota.
    if (
      sendsEmail &&
      (yield* fromPrisma(() => countEmailInvitesSentToday({ userId }))) >=
        MAX_EMAIL_INVITES_PER_DAY
    ) {
      return { ok: false, reason: "dailyLimit" };
    }

    // Participant.email is plain text, so the match is made insensitive here;
    // PollInvite.email is citext and its unique index handles it.
    const participant = yield* fromPrisma(() =>
      prisma.participant.findFirst({
        where: {
          pollId,
          email: { equals: email, mode: "insensitive" },
        },
        select: { id: true },
      }),
    );

    if (participant) {
      return { ok: false, reason: "alreadyResponded" };
    }

    const existing = yield* fromPrisma(() =>
      prisma.pollInvite.findUnique({
        where: { pollId_email: { pollId, email } },
        select: {
          id: true,
          revokedAt: true,
          participantId: true,
          createdAt: true,
        },
      }),
    );

    // A converted invite belongs to the response now, regardless of
    // revokedAt: reactivating it here would clear revokedAt and rotate the
    // token on a row that still points at a participant.
    if (existing?.participantId) {
      return { ok: false, reason: "alreadyResponded" };
    }

    if (existing && existing.revokedAt === null) {
      return { ok: false, reason: "alreadyInvited" };
    }

    const token = generateAccessToken();
    const inviteUrl = shortUrl(getPollInvitePath({ pollId, token }));

    const period = startOfUtcMonth(new Date(yield* Clock.currentTimeMillis));
    // Charged to the poll's space, whoever in it sends. A space that
    // sends its own invites is spared the meter only where nothing caps it: the
    // free allowance is a plan limit, not a reputation guard.
    const spaceId = sendsEmail || inviteLimit !== null ? poll.spaceId : null;
    const ownerId = poll.space?.ownerId;

    const alreadyInvited = {
      ok: false as const,
      reason: "alreadyInvited" as const,
    };

    const inviteSentActivity = (inviteId: string) =>
      ({
        pollId,
        type: "invite_sent",
        userId,
        inviteId,
        payload: { email, name, inviteUrl, emailed: sendsEmail },
      }) as const;

    const reserved = yield* transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        if (sendsEmail) {
          // The check before the transaction fails fast; this one holds. The
          // lock serializes the sender's sends so each one counts the others'
          // pending events. Taken before the allowance lock, always in this
          // order, so two sends cannot deadlock.
          // $executeRaw because Prisma can't deserialize the void the lock
          // returns.
          yield* fromPrisma(
            () =>
              tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`daily_email_invites:${userId}`}))`,
          );
          if (
            (yield* fromPrisma(() =>
              countEmailInvitesSentToday({ db: tx, userId }),
            )) >= MAX_EMAIL_INVITES_PER_DAY
          ) {
            return yield* new DailyLimitReached();
          }
        }

        let used: number | null = null;
        if (spaceId && ownerId) {
          used = yield* reserveEmailInviteSlot({
            spaceId,
            ownerId,
            period,
            limit: inviteLimit,
          });
          if (used === null) {
            return yield* new FreeLimitReached();
          }
        }

        let row: SentPollInvite;
        if (existing) {
          // A revoked row is reactivated with a fresh token so a leaked old
          // link never regains access. The claim only succeeds while the row
          // is still revoked, so two concurrent sends cannot both take it.
          const { count } = yield* fromPrisma(() =>
            tx.pollInvite.updateMany({
              where: { id: existing.id, revokedAt: { not: null } },
              data: { revokedAt: null, token, name },
            }),
          );
          if (count === 0) {
            return yield* new InviteClaimedElsewhere();
          }
          row = {
            id: existing.id,
            email,
            name,
            inviteUrl,
            createdAt: existing.createdAt,
          };
        } else {
          const created = yield* fromPrisma(() =>
            tx.pollInvite.create({
              data: { pollId, email, name, token },
              select: { id: true, email: true, name: true, createdAt: true },
            }),
          );
          row = { ...created, inviteUrl };
        }

        // The event fans out as poll.invite.created, which hands the link to
        // the space's webhooks. An emailed invite records it once the send
        // has settled (below), so a link the rollback cancels is never
        // published. A space that sends its own invites gets the link now.
        if (!sendsEmail) {
          yield* fromPrisma(() =>
            recordPollActivities(tx, [inviteSentActivity(row.id)]),
          );
        } else {
          yield* fromPrisma(() =>
            recordPollActivities(tx, [
              {
                pollId,
                type: "invite_pending",
                userId,
                inviteId: row.id,
                payload: { inviteUrl },
              },
            ]),
          );
        }

        return {
          ok: true as const,
          invite: row,
          usage:
            used === null
              ? null
              : toEmailInviteUsage({ used, limit: inviteLimit }),
        };
      }),
    ).pipe(
      Effect.catchTags({
        DailyLimitReached: () =>
          Effect.succeed({
            ok: false as const,
            reason: "dailyLimit" as const,
          }),
        FreeLimitReached: () =>
          Effect.succeed({
            ok: false as const,
            reason: "freeLimit" as const,
            usage: toEmailInviteUsage({
              used: inviteLimit ?? 0,
              limit: inviteLimit,
            }),
          }),
        // A concurrent send for the same poll/email either claimed the revoked
        // row first or raced the unique index on create.
        InviteClaimedElsewhere: () => Effect.succeed(alreadyInvited),
        DatabaseError: (error) =>
          error.cause instanceof Prisma.PrismaClientKnownRequestError &&
          error.cause.code === "P2002"
            ? Effect.succeed(alreadyInvited)
            : Effect.fail(error),
      }),
    );

    if (!reserved.ok) {
      return reserved;
    }

    const { invite, usage } = reserved;

    // The space sends its own invites: the poll.invite.created webhook
    // carries the link.
    if (!sendsEmail) {
      scheduleWebhookDispatch({ pollId });
      return { ok: true, invite, usage };
    }

    // This attempt's pending event. A reactivated invite keeps its id, so the
    // link (which carries this attempt's token) tells it from another send's.
    const pendingActivityWhere = {
      pollId,
      inviteId: invite.id,
      type: "invite_pending",
      userId,
      payload: { path: ["inviteUrl"], equals: inviteUrl },
    } satisfies Prisma.PollActivityWhereInput;

    // The email is out, so the invite stands whatever happens next. A failed
    // write here loses the event (and its webhook) rather than failing a
    // send that a retry would then refuse as already invited.
    //
    // The swap is keyed on this attempt's pending event, so a retry after a
    // commit whose acknowledgement was lost records nothing twice. If the host
    // removed and re-invited the address while this email was in flight, the
    // row now carries another token: the old link is dead, so no event is
    // published for it. Its pending event stays instead, because the email
    // did go out and must keep counting toward the sender's daily cap.
    const recordInviteSent = transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        // FOR UPDATE holds the row until this commits, so a revoke or
        // re-invite cannot land between this check and the event.
        const current = yield* fromPrisma(
          () => tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM poll_invites
          WHERE id = ${invite.id} AND token = ${token} AND revoked_at IS NULL
          FOR UPDATE`,
        );
        if (current.length === 0) {
          return;
        }
        const { count: pending } = yield* fromPrisma(() =>
          tx.pollActivity.deleteMany({
            where: pendingActivityWhere,
          }),
        );
        if (pending > 0) {
          yield* fromPrisma(() =>
            recordPollActivities(tx, [inviteSentActivity(invite.id)]),
          );
        }
      }),
    ).pipe(
      Effect.retry({
        schedule: Schedule.exponential("100 millis"),
        times: 2,
      }),
      Effect.tap(() => Effect.sync(() => scheduleWebhookDispatch({ pollId }))),
      Effect.catchTag("DatabaseError", (error) =>
        Effect.sync(() =>
          logger.error(
            { error: error.cause, pollId, inviteId: invite.id },
            "Failed to record a sent poll invite",
          ),
        ),
      ),
      Effect.as<SendPollInviteResult>({ ok: true, invite, usage }),
    );

    return yield* Effect.tryPromise({
      try: async () =>
        sendPollInviteEmail({
          to: email,
          // Sent on the host's behalf, so replies go to them rather than the
          // From address. Reply-To is outside DMARC alignment.
          replyTo: sender.email,
          locale: sender.locale ?? "en",
          branding: poll.space
            ? await getSpaceBranding(poll.space)
            : await getInstanceBranding(),
          props: {
            hostName: sender.name,
            pollTitle: poll.title,
            inviteUrl,
          },
        }),
      catch: (cause) => new PollInviteEmailError({ cause }),
    }).pipe(
      Effect.flatMap((sent) =>
        sent
          ? recordInviteSent
          : Effect.fail(
              new PollInviteEmailError({
                cause: new Error("The mail transport refused the invite email"),
              }),
            ),
      ),
      Effect.catchTag("PollInviteEmailError", (error) =>
        Effect.gen(function* () {
          logger.error(
            { error: error.cause, pollId, inviteId: invite.id },
            "Failed to send poll invite email",
          );
          const revokedAt = new Date(yield* Clock.currentTimeMillis);
          // Undo the row and its usage slot so the list never shows an
          // invite that was never delivered. A reactivated row goes back to
          // revoked. No invite_sent was recorded for this attempt; its
          // pending event goes so the daily cap gets the send back.
          return yield* transaction(
            Effect.gen(function* () {
              const tx = yield* Transaction;

              const { count: pending } = yield* fromPrisma(() =>
                tx.pollActivity.deleteMany({
                  where: pendingActivityWhere,
                }),
              );
              // Only the run that removes this attempt's pending event gives
              // its slot back, so a retry after a committed cleanup does not
              // release a second one.
              if (spaceId && pending > 0) {
                yield* releaseEmailInviteSlot({ spaceId, period });
              }
              // Matching the token as well as the id leaves a later send that
              // re-rotated the row alone.
              if (existing) {
                yield* fromPrisma(() =>
                  tx.pollInvite.updateMany({
                    where: { id: invite.id, token },
                    data: { revokedAt },
                  }),
                );
              } else {
                yield* fromPrisma(() =>
                  tx.pollInvite.deleteMany({
                    where: { id: invite.id, token },
                  }),
                );
              }
            }),
          ).pipe(
            // Every write is keyed on this attempt's token or its pending
            // event, so a retry after a lost commit acknowledgement changes
            // nothing.
            Effect.retry({
              schedule: Schedule.exponential("100 millis"),
              times: 2,
            }),
            Effect.as<SendPollInviteResult>({
              ok: false,
              reason: "sendFailed",
            }),
            // The caller is told the invite is still there: retrying would
            // only be refused as already invited.
            Effect.catchTag("DatabaseError", (rollbackError) =>
              Effect.sync((): SendPollInviteResult => {
                logger.error(
                  { error: rollbackError.cause, pollId, inviteId: invite.id },
                  "Failed to roll back undelivered poll invite",
                );
                return {
                  ok: false,
                  reason: "sendFailedInviteKept",
                  inviteId: invite.id,
                };
              }),
            ),
          );
        }),
      ),
    );
  },
);

type SendPollInviteFailure = Extract<
  SendPollInviteResult,
  { ok: false }
>["reason"];

export type SendPollInvitesResult =
  | {
      ok: true;
      /** One per address, in the order given. A null reason means sent. */
      results: { email: string; reason: SendPollInviteFailure | null }[];
      /** The allowance after the batch; null when there is no limit. */
      usage: EmailInviteUsage | null;
    }
  | { ok: false; reason: "notFound" | "pollClosed" | "paymentRequired" }
  | { ok: false; reason: "freeLimit"; usage: EmailInviteUsage | null }
  | {
      ok: false;
      reason: "dailyLimit";
      /** How many the sender can still send today. */
      remaining: number;
    };

/**
 * Invites several people at once. A batch that doesn't fit in what is left of
 * the free allowance or the daily cap is refused before anything is sent, so
 * the host chooses who to leave out. Past that, each invite succeeds or fails
 * on its own.
 */
export const sendPollInvites = Effect.fn("pollInvite.sendPollInvites")(
  function* ({
    pollId,
    userId,
    invitees,
  }: {
    pollId: string;
    userId: string;
    invitees: PollInvitee[];
  }): Effect.fn.Return<SendPollInvitesResult, DatabaseError, Database> {
    const unique = [
      ...new Map(invitees.map((invitee) => [invitee.email, invitee])).values(),
    ];

    const poll = yield* fromPrisma(() =>
      prisma.poll.findFirst({
        where: { id: pollId, deleted: false },
        select: {
          status: true,
          space: {
            select: {
              ownerId: true,
              tier: true,
              selfManagedParticipantEmails: true,
            },
          },
        },
      }),
    );

    if (!poll) {
      return { ok: false, reason: "notFound" };
    }

    if (poll.status !== "open") {
      return { ok: false, reason: "pollClosed" };
    }

    const limit = getEmailInviteLimit({
      tier: resolveSpaceTier(poll.space?.tier ?? "hobby"),
    });
    const ownerId = poll.space?.ownerId;

    if (limit !== null && !ownerId) {
      return { ok: false, reason: "paymentRequired" };
    }

    // Anyone already invited or responded is refused below and spends nothing.
    const newCount = yield* fromPrisma(() =>
      countUninvitedEmails({
        pollId,
        emails: unique.map(({ email }) => email),
      }),
    );

    const usage =
      limit !== null && ownerId
        ? toEmailInviteUsage({
            used: yield* fromPrisma(() =>
              getFreeEmailInviteUsageCount({ ownerId }),
            ),
            limit,
          })
        : null;
    if (usage && usage.used + newCount > usage.limit) {
      return { ok: false, reason: "freeLimit", usage };
    }

    if (sendsParticipantEmails(poll.space)) {
      const sentToday = yield* fromPrisma(() =>
        countEmailInvitesSentToday({ userId }),
      );
      const remaining = Math.max(MAX_EMAIL_INVITES_PER_DAY - sentToday, 0);
      if (newCount > remaining) {
        return { ok: false, reason: "dailyLimit", remaining };
      }
    }

    const sendOne = ({ email, name }: PollInvitee) =>
      sendPollInvite({ pollId, userId, email, name }).pipe(
        Effect.map((result) => ({
          email,
          reason: result.ok ? null : result.reason,
        })),
        // The others may already be delivered, so one unexpected failure
        // must not turn the whole batch into an error.
        Effect.catchCause((cause) =>
          Effect.sync(() => {
            logger.error(
              { error: Cause.squash(cause), pollId },
              "Failed to send a batched invite",
            );
            return { email, reason: "sendFailed" as const };
          }),
        ),
      );

    // In groups, each finished (rollbacks included) before the next starts,
    // so a failed send gives its slot back before a later address needs it.
    const results: { email: string; reason: SendPollInviteFailure | null }[] =
      [];
    for (let i = 0; i < unique.length; i += EMAIL_INVITE_BATCH_CONCURRENCY) {
      results.push(
        ...(yield* Effect.forEach(
          unique.slice(i, i + EMAIL_INVITE_BATCH_CONCURRENCY),
          sendOne,
          { concurrency: "unbounded" },
        )),
      );
    }

    // Added up rather than read again: a failed read here would report
    // delivered invites as an error.
    // A kept invite still holds its usage slot, so it counts as spent.
    const sentCount = results.filter(
      ({ reason }) => reason === null || reason === "sendFailedInviteKept",
    ).length;
    return {
      ok: true,
      results,
      usage:
        usage &&
        toEmailInviteUsage({
          used: usage.used + sentCount,
          limit: usage.limit,
        }),
    };
  },
);

/**
 * The pending invite behind an emailed link. Only the token counts as proof:
 * a typed address is unverified, so matching on it would let anyone claim
 * someone else's invite. Read inside the response's transaction so the
 * response can take the invite's token as its own. Two responses racing on
 * one link both find the row; the second fails on the participant token's
 * unique index rather than silently claiming a token already in use.
 */
export const findPendingPollInvite = Effect.fn(
  "pollInvite.findPendingPollInvite",
)(function* ({ pollId, token }: { pollId: string; token: string }) {
  const tx = yield* Transaction;

  return yield* fromPrisma(() =>
    tx.pollInvite.findFirst({
      where: { pollId, token, participantId: null, revokedAt: null },
      select: { id: true, token: true, email: true },
    }),
  );
});

/**
 * The invite a response answered, if it came through one. Read inside the
 * response's transaction so its activity records the invite as it stood.
 */
export const findPollInviteForParticipant = Effect.fn(
  "pollInvite.findPollInviteForParticipant",
)(function* ({ participantId }: { participantId: string }) {
  const tx = yield* Transaction;

  return yield* fromPrisma(() =>
    tx.pollInvite.findUnique({
      where: { participantId },
      select: { id: true, email: true },
    }),
  );
});

/**
 * Joins a new response to the invite it answers, so the host's list flips
 * from Sent to Responded. Runs inside the response's transaction so the join
 * commits with the participant.
 */
export const attachParticipantToInvite = Effect.fn(
  "pollInvite.attachParticipantToInvite",
)(function* ({
  inviteId,
  participantId,
}: {
  inviteId: string;
  participantId: string;
}) {
  const tx = yield* Transaction;

  yield* fromPrisma(() =>
    tx.pollInvite.update({
      where: { id: inviteId },
      data: { participantId },
      select: { id: true },
    }),
  );
});

/**
 * Marks an invite as opened the first time its emailed link is followed.
 * The token is the only credential, so an unknown, revoked or converted
 * token is a no-op rather than an error. First open wins: the claim on
 * `openedAt IS NULL` also serialises concurrent opens of the same link, so
 * the activity event is written exactly once.
 */
export const recordPollInviteOpen = Effect.fn(
  "pollInvite.recordPollInviteOpen",
)(function* ({ pollId, token }: { pollId: string; token: string }) {
  const openedAt = new Date(yield* Clock.currentTimeMillis);
  return yield* transaction(
    Effect.gen(function* () {
      const tx = yield* Transaction;

      const invite = yield* fromPrisma(() =>
        tx.pollInvite.findFirst({
          where: {
            pollId,
            token,
            revokedAt: null,
            participantId: null,
            openedAt: null,
          },
          select: { id: true, email: true },
        }),
      );

      if (!invite) {
        return false;
      }

      const { count } = yield* fromPrisma(() =>
        tx.pollInvite.updateMany({
          where: { id: invite.id, openedAt: null },
          data: { openedAt },
        }),
      );

      if (count === 0) {
        return false;
      }

      yield* fromPrisma(() =>
        recordPollActivities(tx, [
          {
            pollId,
            type: "invite_opened",
            inviteId: invite.id,
            payload: { email: invite.email },
          },
        ]),
      );

      return true;
    }),
  );
});

export type RevokePollInviteResult =
  | { ok: true }
  | { ok: false; reason: "notFound" | "alreadyResponded" };

/**
 * Removes a pending invite from the host's list. The row is kept and
 * stamped rather than deleted so its token stops resolving and a later
 * re-invite reactivates it with a fresh token. A converted invite belongs
 * to the response, so it is refused here; the host removes the response
 * instead. The claim on `revokedAt IS NULL` serialises concurrent removes
 * so the activity event is written once.
 */
export const revokePollInvite = Effect.fn("pollInvite.revokePollInvite")(
  function* ({
    pollId,
    inviteId,
    userId,
  }: {
    pollId: string;
    inviteId: string;
    userId: string;
  }): Effect.fn.Return<RevokePollInviteResult, DatabaseError, Database> {
    const revokedAt = new Date(yield* Clock.currentTimeMillis);
    return yield* transaction(
      Effect.gen(function* () {
        const tx = yield* Transaction;

        const invite = yield* fromPrisma(() =>
          tx.pollInvite.findFirst({
            where: { id: inviteId, pollId, revokedAt: null },
            select: { id: true, email: true, participantId: true },
          }),
        );

        if (!invite) {
          return { ok: false, reason: "notFound" };
        }

        if (invite.participantId) {
          return { ok: false, reason: "alreadyResponded" };
        }

        const { count } = yield* fromPrisma(() =>
          tx.pollInvite.updateMany({
            where: { id: invite.id, revokedAt: null, participantId: null },
            data: { revokedAt },
          }),
        );

        if (count === 0) {
          return { ok: false, reason: "notFound" };
        }

        yield* fromPrisma(() =>
          recordPollActivities(tx, [
            {
              pollId,
              type: "invite_revoked",
              userId,
              inviteId: invite.id,
              payload: { email: invite.email },
            },
          ]),
        );

        return { ok: true };
      }),
    );
  },
);
