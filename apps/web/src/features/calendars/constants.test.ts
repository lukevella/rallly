import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("GOOGLE_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  vi.stubEnv("MICROSOFT_CLIENT_ID", "id");
  vi.stubEnv("MICROSOFT_CLIENT_SECRET", "secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it.each([
  ["", []],
  ["google", ["google"]],
  ["outlook", ["outlook"]],
  [" Outlook, google ", ["google", "outlook"]],
])("offers the providers listed in %j", async (value, expected) => {
  vi.stubEnv("CALENDAR_PROVIDERS", value);
  const { availableCalendarProviders, isCalendarsEnabled } = await import(
    "./constants"
  );

  expect(availableCalendarProviders).toEqual(expected);
  expect(isCalendarsEnabled).toBe(expected.length > 0);
});

it("doesn't offer a listed provider that has no OAuth app", async () => {
  vi.stubEnv("CALENDAR_PROVIDERS", "google,outlook");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
  const { availableCalendarProviders, enabledCalendarProviders } = await import(
    "./constants"
  );

  expect(enabledCalendarProviders).toEqual(["google", "outlook"]);
  expect(availableCalendarProviders).toEqual(["outlook"]);
});
