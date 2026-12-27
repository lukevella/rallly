import "server-only";

import { randomInt } from "node:crypto";
import { Clock, Data, Effect } from "effect";
import { fromAuthAdapter } from "@/lib/effect/auth-adapter";
import { query } from "@/lib/effect/db";
import {
  ACCOUNT_DELETION_CODE_MAX_ATTEMPTS,
  ACCOUNT_DELETION_CODE_TTL_MS,
} from "./constants";
import { parseStoredCode } from "./utils";

export class AccountDeletionCodeError extends Data.TaggedError(
  "AccountDeletionCodeError",
)<{
  reason: "invalid" | "expired" | "tooManyAttempts";
}> {}

// The address is part of the key: a code proves access to the inbox it was
// sent to, so it stops working when the account's email changes. Better-Auth's
// own codes are not used, because one sent for signing in would also delete
// the account.
function getCodeIdentifier({
  userId,
  email,
}: {
  userId: string;
  email: string;
}) {
  return `delete-account-otp-${userId}:${email.toLowerCase()}`;
}

/**
 * Returns the code to email. A code that still works is reused, so the user
 * can enter the one from any email they received; its wrong attempts still
 * count.
 */
export const issueAccountDeletionCode = Effect.fn(
  "accountDeletion.issueAccountDeletionCode",
)(function* ({ userId, email }: { userId: string; email: string }) {
  const identifier = getCodeIdentifier({ userId, email });
  const now = yield* Clock.currentTimeMillis;
  const expiresAt = new Date(now + ACCOUNT_DELETION_CODE_TTL_MS);

  const existing = yield* fromAuthAdapter((adapter) =>
    adapter.findVerificationValue(identifier),
  );

  if (existing && existing.expiresAt.getTime() > now) {
    yield* fromAuthAdapter((adapter) =>
      adapter.updateVerificationByIdentifier(identifier, { expiresAt }),
    );
    return parseStoredCode(existing.value).code;
  }

  if (existing) {
    yield* fromAuthAdapter((adapter) =>
      adapter.deleteVerificationByIdentifier(identifier),
    );
  }

  const code = randomInt(1_000_000).toString().padStart(6, "0");
  yield* fromAuthAdapter((adapter) =>
    adapter.createVerificationValue({
      identifier,
      value: `${code}:0`,
      expiresAt,
    }),
  );
  return code;
});

/**
 * Succeeds once per code. Consuming the record is atomic, so concurrent
 * guesses cannot share an attempt: only one of them gets the record, and a
 * wrong guess puts it back with one attempt fewer.
 */
export const consumeAccountDeletionCode = Effect.fn(
  "accountDeletion.consumeAccountDeletionCode",
)(function* ({
  userId,
  email,
  code,
}: {
  userId: string;
  email: string;
  code: string;
}) {
  const identifier = getCodeIdentifier({ userId, email });
  const now = yield* Clock.currentTimeMillis;

  const consumed = yield* fromAuthAdapter((adapter) =>
    adapter.consumeVerificationValue(identifier),
  );

  // Also the case after a deletion that failed halfway: the code is spent,
  // and the user needs a new one to retry.
  if (!consumed || consumed.expiresAt.getTime() <= now) {
    return yield* new AccountDeletionCodeError({ reason: "expired" });
  }

  const stored = parseStoredCode(consumed.value);
  if (stored.code === code) {
    return;
  }

  const wrongAttempts = stored.wrongAttempts + 1;
  if (wrongAttempts >= ACCOUNT_DELETION_CODE_MAX_ATTEMPTS) {
    return yield* new AccountDeletionCodeError({ reason: "tooManyAttempts" });
  }

  yield* fromAuthAdapter((adapter) =>
    adapter.createVerificationValue({
      identifier,
      value: `${stored.code}:${wrongAttempts}`,
      expiresAt: consumed.expiresAt,
    }),
  );
  return yield* new AccountDeletionCodeError({ reason: "invalid" });
});

// deletedAt is not a Better-Auth field and is never part of the session
// snapshot, so a plain Prisma write is safe here — no internalAdapter needed.
export const cancelAccountDeletion = Effect.fn(
  "accountDeletion.cancelAccountDeletion",
)(function* ({ userId }: { userId: string }) {
  yield* query((db) =>
    db.user.update({
      where: { id: userId },
      data: { deletedAt: null },
    }),
  );
});
