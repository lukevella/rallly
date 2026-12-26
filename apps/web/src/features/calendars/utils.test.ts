import { describe, expect, it } from "vitest";
import {
  canCreateEventsIn,
  canReadGoogleCalendars,
  getOwnedCalendarAccounts,
  hasCalendar,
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

describe("canCreateEventsIn", () => {
  const calendar = {
    isDeleted: false,
    isWritable: true,
    providerData: { accessRole: "owner" },
    calendarConnection: {
      userId: "host",
      provider: "google",
      credential: {
        scopes: ["https://www.googleapis.com/auth/calendar.events.owned"],
      },
    },
  };

  it("accepts the user's own calendar", () => {
    expect(canCreateEventsIn({ calendar, userId: "host" })).toBe(true);
  });

  it("rejects a calendar in someone else's account", () => {
    expect(canCreateEventsIn({ calendar, userId: "member" })).toBe(false);
  });

  it("rejects a calendar that is gone, shared or without event access", () => {
    for (const change of [
      { isDeleted: true },
      { providerData: { accessRole: "writer" } },
      {
        calendarConnection: {
          ...calendar.calendarConnection,
          credential: { scopes: [] },
        },
      },
    ]) {
      expect(
        canCreateEventsIn({
          calendar: { ...calendar, ...change },
          userId: "host",
        }),
      ).toBe(false);
    }
  });
});

describe("getOwnedCalendarAccounts", () => {
  const accounts = getOwnedCalendarAccounts([
    {
      id: "work",
      email: "work@example.com",
      providerCalendars: [
        { id: "mine", name: "Work", isOwned: true },
        { id: "shared", name: "Team", isOwned: false },
      ],
    },
    {
      id: "other",
      email: "other@example.com",
      providerCalendars: [{ id: "holidays", name: "Holidays", isOwned: false }],
    },
  ]);

  it("leaves out shared calendars, and accounts with nothing else", () => {
    expect(accounts).toEqual([
      {
        id: "work",
        email: "work@example.com",
        calendars: [{ id: "mine", name: "Work" }],
      },
    ]);
  });

  it("says whether a calendar can be picked", () => {
    expect(hasCalendar(accounts, "mine")).toBe(true);
    expect(hasCalendar(accounts, "shared")).toBe(false);
    expect(hasCalendar(accounts, null)).toBe(false);
  });
});
