import { describe, expect, it } from "vitest";
import {
  canCreateEventsIn,
  canReadGoogleCalendars,
  getCalendarColor,
  getOwnedCalendarAccounts,
  hasCalendar,
  isOwnedCalendar,
  needsReconnect,
  resolveCalendarAccess,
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

  it("judges an Outlook account by its own permissions", () => {
    const outlook = (scopes: string[]) =>
      needsReconnect({ provider: "microsoft", credential: { scopes } });
    expect(outlook(["User.Read", "OnlineMeetings.ReadWrite"])).toBe(true);
    expect(outlook(["User.Read", "Calendars.ReadWrite"])).toBe(false);
  });
});

describe("getCalendarColor", () => {
  it("reads the color Google returned", () => {
    expect(getCalendarColor({ backgroundColor: "#9fe1e7" })).toBe("#9fe1e7");
  });

  it("reads the color Outlook returned", () => {
    expect(getCalendarColor({ hexColor: "#0078d4" })).toBe("#0078d4");
    expect(getCalendarColor({ hexColor: "" })).toBeNull();
  });

  it("is null when there is no usable color", () => {
    expect(getCalendarColor(null)).toBeNull();
    expect(getCalendarColor({ accessRole: "owner" })).toBeNull();
    expect(getCalendarColor({ backgroundColor: "url(x)" })).toBeNull();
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

  it("reads an Outlook calendar, which has no role", () => {
    const providerData = { canEdit: true };
    expect(isOwnedCalendar({ isWritable: true, providerData })).toBe(true);
    // Shared with the user, who may write to it.
    expect(isOwnedCalendar({ isWritable: false, providerData })).toBe(false);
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

  it("accepts the user's own Outlook calendar", () => {
    const outlook = {
      ...calendar,
      providerData: { canEdit: true },
      calendarConnection: {
        userId: "host",
        provider: "microsoft",
        credential: { scopes: ["User.Read", "Calendars.ReadWrite"] },
      },
    };
    expect(canCreateEventsIn({ calendar: outlook, userId: "host" })).toBe(true);
  });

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

describe("resolveCalendarAccess", () => {
  const off = {
    testUserEmails: ["tester@example.com"],
    isCalendarsEnabled: false,
    isCalendarEventsEnabled: false,
    isOutlookCalendarEnabled: false,
    isMicrosoftAppConfigured: true,
  };

  it("gives a test user every feature while both are off", () => {
    expect(
      resolveCalendarAccess({ ...off, email: "tester@example.com" }),
    ).toEqual({
      calendars: true,
      calendarEvents: true,
      outlookCalendar: true,
    });
  });

  it("gives nobody else a feature that is off", () => {
    for (const email of ["someone@example.com", "", undefined]) {
      expect(resolveCalendarAccess({ ...off, email })).toEqual({
        calendars: false,
        calendarEvents: false,
        outlookCalendar: false,
      });
    }
  });

  it("keeps creating events off for others once conflicts are open", () => {
    const conflictsOpen = { ...off, isCalendarsEnabled: true };
    expect(
      resolveCalendarAccess({ ...conflictsOpen, email: "someone@example.com" }),
    ).toEqual({
      calendars: true,
      calendarEvents: false,
      outlookCalendar: false,
    });
    expect(
      resolveCalendarAccess({ ...conflictsOpen, email: "tester@example.com" }),
    ).toEqual({
      calendars: true,
      calendarEvents: true,
      outlookCalendar: true,
    });
  });

  it("offers Outlook to nobody without a Microsoft app", () => {
    expect(
      resolveCalendarAccess({
        ...off,
        email: "tester@example.com",
        isOutlookCalendarEnabled: true,
        isMicrosoftAppConfigured: false,
      }).outlookCalendar,
    ).toBe(false);
  });

  it("ignores the case of the email", () => {
    expect(
      resolveCalendarAccess({ ...off, email: "Tester@Example.com" }).calendars,
    ).toBe(true);
  });
});

describe("getOwnedCalendarAccounts", () => {
  const accounts = getOwnedCalendarAccounts([
    {
      id: "work",
      email: "work@example.com",
      providerCalendars: [
        { id: "mine", name: "Work", color: "#16a765", isOwned: true },
        { id: "shared", name: "Team", color: null, isOwned: false },
      ],
    },
    {
      id: "other",
      email: "other@example.com",
      providerCalendars: [
        { id: "holidays", name: "Holidays", color: null, isOwned: false },
      ],
    },
  ]);

  it("leaves out shared calendars, and accounts with nothing else", () => {
    expect(accounts).toEqual([
      {
        id: "work",
        email: "work@example.com",
        calendars: [{ id: "mine", name: "Work", color: "#16a765" }],
      },
    ]);
  });

  it("says whether a calendar can be picked", () => {
    expect(hasCalendar(accounts, "mine")).toBe(true);
    expect(hasCalendar(accounts, "shared")).toBe(false);
    expect(hasCalendar(accounts, null)).toBe(false);
  });
});
