import { describe, expect, it } from "vitest";
import { canReadGoogleCalendars } from "./utils";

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
