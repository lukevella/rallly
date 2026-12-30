import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { Effect } from "effect";
import { loadCredential } from "@/features/credentials/data";
import {
  saveOAuthCredentials,
  saveRefreshedTokens,
} from "@/features/credentials/mutations";
import { Database } from "@/lib/effect/db";
import { createUserInDb } from "./test-utils";

const email = `credentials-${Date.now().toString(36)}@example.com`;
let userId: string;

test.beforeAll(async () => {
  userId = (await createUserInDb({ email, name: "Credential Owner" })).id;
});

test.afterAll(async () => {
  // Unset when the setup failed, and Prisma drops an undefined filter.
  if (userId) {
    await prisma.user.deleteMany({ where: { id: userId } });
  }
});

const run = <A, E>(effect: Effect.Effect<A, E, Database>) =>
  Effect.runPromise(effect.pipe(Effect.provide(Database.layer(() => prisma))));

const tokens = (accessToken: string) => ({
  accessToken,
  refreshToken: "refresh",
  expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  scopes: ["calendar"],
});

async function connect(accessToken: string) {
  const { id } = await run(
    saveOAuthCredentials({
      userId,
      provider: "google",
      providerAccountId: "account",
      tokens: tokens(accessToken),
    }),
  );
  const credential = await loadCredential(id);
  if (!credential) {
    throw new Error("The credential was not saved");
  }
  return credential;
}

test("saves refreshed tokens", async () => {
  const credential = await connect("expired");

  await run(saveRefreshedTokens({ credential, tokens: tokens("refreshed") }));

  expect((await loadCredential(credential.id))?.secret).toMatchObject({
    accessToken: "refreshed",
    refreshToken: "refresh",
  });
});

test("keeps the tokens of a connection made during the refresh", async () => {
  const credential = await connect("expired");
  await connect("reconnected");

  await run(saveRefreshedTokens({ credential, tokens: tokens("refreshed") }));

  expect((await loadCredential(credential.id))?.secret.accessToken).toBe(
    "reconnected",
  );
});

test("keeps every permission when Microsoft connections overlap", async () => {
  const connectMicrosoft = (scope: string) =>
    run(
      saveOAuthCredentials({
        userId,
        provider: "microsoft",
        providerAccountId: "account",
        tokens: { ...tokens(scope), scopes: ["User.Read", scope] },
      }),
    );
  const { id } = await connectMicrosoft("first");

  const added = ["a", "b", "c", "d", "e"];
  await Promise.all(added.map(connectMicrosoft));

  const { scopes } = await prisma.credential.findUniqueOrThrow({
    where: { id },
  });
  expect([...new Set(scopes)].sort()).toEqual(
    ["User.Read", "first", ...added].sort(),
  );
});
