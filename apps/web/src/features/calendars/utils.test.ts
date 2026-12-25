import { describe, expect, it } from "vitest";
import {
  canReadGoogleCalendars,
  isOwnedCalendar,
  needsReconnect,
} from "./utils";

const calendarList =
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const freeBusy = "https://www.googleapis.com/auth/calendar.freebusy";
const email = "https://www.googleapis.com/auth/userinfo.email";

describe("canReadGoogleCalendars", () => {
  it("accepts a grant with both calendar permissions", () => {
    expect(canReadGoogleCalendars([email, freeBusy, calendarList])).toBe(true);
  });

  it("rejects a grant where either permission was left unticked", () => {
    expect(canReadGoogleCalendars([email, calendarList])).toBe(false);
    expect(canReadGoogleCalendars([email, freeBusy])).toBe(false);
  });

  it("rejects a connection made with the old, wider permissions", () => {
    expect(
      canReadGoogleCalendars([
        email,
        "https://www.googleapis.com/auth/calendar.readonly",
        "https://www.googleapis.com/auth/calendar.events",
      ]),
    ).toBe(false);
  });
});

describe("needsReconnect", () => {
  it("is true for a Google account without the calendar permissions", () => {
    expect(
      needsReconnect({ provider: "google", credential: { scopes: [email] } }),
    ).toBe(true);
  });

  it("is false once both permissions are granted", () => {
    expect(
      needsReconnect({
        provider: "google",
        credential: { scopes: [calendarList, freeBusy] },
      }),
    ).toBe(false);
  });

  it("does not judge another provider by Google's permissions", () => {
    expect(
      needsReconnect({ provider: "microsoft", credential: { scopes: [] } }),
    ).toBe(false);
  });
});

describe("isOwnedCalendar", () => {
  it("accepts a calendar the user owns", () => {
    expect(
      isOwnedCalendar({
        isWritable: true,
        providerData: { accessRole: "owner" },
      }),
    ).toBe(true);
  });

  it("rejects an older row for a calendar shared with write access", () => {
    expect(
      isOwnedCalendar({
        isWritable: true,
        providerData: { accessRole: "writer" },
      }),
    ).toBe(false);
  });

  it("rejects a row that is not writable", () => {
    expect(
      isOwnedCalendar({
        isWritable: false,
        providerData: { accessRole: "owner" },
      }),
    ).toBe(false);
  });

  it("rejects a row without a known role", () => {
    expect(isOwnedCalendar({ isWritable: true, providerData: null })).toBe(
      false,
    );
  });
});
