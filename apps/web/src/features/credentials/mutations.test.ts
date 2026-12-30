import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { Database } from "@/lib/effect/db";
import { saveOAuthCredentials } from "./mutations";

vi.mock("@/env", () => ({
  env: { SECRET_PASSWORD: "abcdef1234567890abcdef1234567890" },
}));

async function reconnect(provider: string) {
  const update = vi.fn(async (_args: unknown) => ({ id: "credential" }));
  await Effect.runPromise(
    saveOAuthCredentials({
      userId: "user",
      provider,
      providerAccountId: "account",
      tokens: { accessToken: "token", scopes: ["shared", "new"] },
    }).pipe(
      Effect.provide(
        Database.layer(
          () =>
            ({
              credential: {
                findUnique: async () => ({
                  id: "credential",
                  scopes: ["shared", "old"],
                }),
                update,
              },
            }) as never,
        ),
      ),
    ),
  );
  return update.mock.calls[0]?.[0];
}

it("adds to what a Microsoft account granted before", async () => {
  expect(await reconnect("microsoft")).toMatchObject({
    data: { scopes: ["shared", "old", "new"] },
  });
});

it("replaces what a Google account granted before", async () => {
  expect(await reconnect("google")).toMatchObject({
    data: { scopes: ["shared", "new"] },
  });
});
