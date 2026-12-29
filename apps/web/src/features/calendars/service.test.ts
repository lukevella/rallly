import { Effect } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GoogleCalendarService } from "./google/service";
import { createCalendarService } from "./service";

vi.mock("@/env", () => ({
  env: { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
}));
vi.mock("@/features/credentials/mutations", () => ({
  replaceOAuthCredentialTokens: () => Effect.never,
}));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("goes on with the refreshed token when saving it hangs", async () => {
  vi.spyOn(GoogleCalendarService, "refreshAccessToken").mockResolvedValue({
    accessToken: "new",
    expiresAt: undefined,
  });
  const service = createCalendarService({
    provider: "google",
    credential: {
      id: "credential",
      type: "oauth",
      provider: "google",
      secret: { accessToken: "old", refreshToken: "refresh", scopes: [] },
      scopes: [],
      expiresAt: undefined,
      updatedAt: new Date(),
    },
  });
  await vi.advanceTimersByTimeAsync(3_000);
  await expect(service).resolves.toBeInstanceOf(GoogleCalendarService);
});
