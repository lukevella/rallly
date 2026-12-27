import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_DELETION_CODE_TTL_MS } from "./constants";

type StoredValue = { identifier: string; value: string; expiresAt: Date };

const store = new Map<string, StoredValue>();

// Better-Auth's verification store, in memory. Creating a second record for
// an identifier fails, as the unique column does.
const adapter = {
  findVerificationValue: async (id: string) => store.get(id) ?? null,
  createVerificationValue: async (data: StoredValue) => {
    if (store.has(data.identifier)) {
      throw new Error("Unique constraint failed");
    }
    store.set(data.identifier, data);
  },
  updateVerificationByIdentifier: async (
    id: string,
    data: Partial<StoredValue>,
  ) => {
    const existing = store.get(id);
    if (existing) {
      store.set(id, { ...existing, ...data });
    }
  },
  deleteVerificationByIdentifier: async (id: string) => {
    store.delete(id);
  },
  consumeVerificationValue: async (id: string) => {
    const existing = store.get(id) ?? null;
    store.delete(id);
    return existing;
  },
};

vi.mock("@/lib/effect/auth-adapter", () => ({
  fromAuthAdapter: (run: (a: typeof adapter) => Promise<unknown>) =>
    Effect.promise(() => run(adapter)),
}));

const { consumeAccountDeletionCode, issueAccountDeletionCode } = await import(
  "./mutations"
);

const user = { userId: "user_1", email: "jessie@example.com" };

const issue = (target = user) =>
  Effect.runPromise(
    issueAccountDeletionCode(target) as Effect.Effect<string, never>,
  );

const consume = (code: string, target = user) =>
  Effect.runPromise(
    consumeAccountDeletionCode({ ...target, code }).pipe(
      Effect.as("ok"),
      Effect.catchTag("AccountDeletionCodeError", ({ reason }) =>
        Effect.succeed(reason),
      ),
    ) as Effect.Effect<string, never>,
  );

const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

describe("account deletion code", () => {
  beforeEach(() => {
    store.clear();
    vi.useRealTimers();
  });

  it("accepts the issued code once", async () => {
    const code = await issue();
    expect(code).toMatch(/^\d{6}$/);
    expect(await consume(code)).toBe("ok");
    expect(await consume(code)).toBe("expired");
  });

  it("accepts the right code after a wrong one", async () => {
    const code = await issue();
    expect(await consume(wrong(code))).toBe("invalid");
    expect(await consume(code)).toBe("ok");
  });

  it("invalidates the code on the third wrong attempt, resends included", async () => {
    const code = await issue();
    expect(await consume(wrong(code))).toBe("invalid");
    expect(await issue()).toBe(code);
    expect(await consume(wrong(code))).toBe("invalid");
    expect(await consume(wrong(code))).toBe("tooManyAttempts");
    expect(await consume(code)).toBe("expired");
  });

  it("rejects an expired code and issues a working one after it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await issue();
    vi.setSystemTime(Date.now() + ACCOUNT_DELETION_CODE_TTL_MS);
    const next = await issue();
    expect(await consume(next)).toBe("ok");

    const stale = await issue();
    vi.setSystemTime(Date.now() + ACCOUNT_DELETION_CODE_TTL_MS);
    expect(await consume(stale)).toBe("expired");
  });

  it("does not accept a code sent to another address or account", async () => {
    const code = await issue();
    expect(await consume(code, { ...user, email: "new@example.com" })).toBe(
      "expired",
    );
    expect(await consume(code, { ...user, userId: "user_2" })).toBe("expired");
  });
});
