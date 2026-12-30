import { Effect, Layer } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GOOGLE_CALENDAR_EVENTS_SCOPE } from "@/features/calendars/constants";
import { CalendarProvider } from "@/features/calendars/service";
import type { CalendarService } from "@/features/calendars/types";
import { Database } from "@/lib/effect/db";
import { CALENDAR_REQUEST_TIMEOUT_MS } from "./constants";
import { CalendarEvents } from "./service";

vi.mock("@/env", () => ({ env: {} }));
vi.mock("@/features/calendars/data", () => ({ getCalendarAccess: vi.fn() }));
vi.mock("./data", () => ({
  getCalendarAccountConnection: async () => ({ credentialId: "credential" }),
}));
vi.mock("@/features/credentials/data", () => ({
  loadCredential: async () => ({ scopes: [GOOGLE_CALENDAR_EVENTS_SCOPE] }),
}));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const removeEvent = vi.fn(() => Effect.void);

/** Removes an event when getting a usable token takes this long. */
async function removeAfterTokenTook(ms: number) {
  removeEvent.mockClear();
  const provider = Layer.succeed(
    CalendarProvider,
    CalendarProvider.of({
      connect: () =>
        // One promise that can't be stopped, as a token refresh is.
        Effect.promise(async () => {
          await new Promise((resolve) => setTimeout(resolve, ms));
          return { removeEvent } as unknown as CalendarService;
        }),
    }),
  );
  const exit = Effect.runPromiseExit(
    Effect.gen(function* () {
      const events = yield* CalendarEvents;
      yield* events.remove({
        target: {
          userId: "user",
          provider: "google",
          providerAccountId: "account",
          calendarId: "primary",
        },
        eventId: "event",
        notifyGuests: false,
      });
    }).pipe(
      Effect.provide(CalendarEvents.layerNoDeps.pipe(Layer.provide(provider))),
      Effect.provide(Database.layer(() => ({}) as never)),
    ),
  );
  await vi.advanceTimersByTimeAsync(CALENDAR_REQUEST_TIMEOUT_MS * 2);
  return await exit;
}

it("sends the request once the token is ready", async () => {
  expect((await removeAfterTokenTook(1_000))._tag).toBe("Success");
  expect(removeEvent).toHaveBeenCalledOnce();
});

it("never sends a request that already timed out", async () => {
  const exit = await removeAfterTokenTook(CALENDAR_REQUEST_TIMEOUT_MS + 1_000);
  expect(exit._tag).toBe("Failure");
  expect(removeEvent).not.toHaveBeenCalled();
});
