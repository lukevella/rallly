import { describe, expect, it } from "vitest";
import {
  parseInviteesCsv,
  parseInviteeText,
  rankEmails,
  toInviteSuggestions,
} from "./utils";

describe("parseInviteeText", () => {
  it("splits addresses on commas, semicolons, spaces and new lines", () => {
    expect(
      parseInviteeText(
        "A@example.com, b@example.com;c@example.com\nd@example.com e@example.com",
      ),
    ).toEqual({
      invitees: ["a", "b", "c", "d", "e"].map((name) => ({
        email: `${name}@example.com`,
        name: null,
      })),
      invalid: [],
    });
  });

  it("keeps the names mail apps copy with an address", () => {
    expect(
      parseInviteeText(
        'Jessie Smith <jessie@example.com>, "Kim, Alex" <alex@example.com>, <sam@example.com>',
      ).invitees,
    ).toEqual([
      { email: "jessie@example.com", name: "Jessie Smith" },
      { email: "alex@example.com", name: "Kim, Alex" },
      { email: "sam@example.com", name: null },
    ]);
  });

  it("does not take an address for a name", () => {
    expect(
      parseInviteeText(
        "a@example.com Sam Lee <sam@example.com> b@example.com <b@example.com>",
      ).invitees,
    ).toEqual([
      { email: "a@example.com", name: null },
      { email: "sam@example.com", name: "Sam Lee" },
      { email: "b@example.com", name: null },
    ]);
  });

  it("keeps a quoted name that reads as an address", () => {
    expect(
      parseInviteeText(
        '"team@example.com" <sam@example.com>, "b@example.com" <b@example.com>',
      ).invitees,
    ).toEqual([
      { email: "sam@example.com", name: "team@example.com" },
      { email: "b@example.com", name: null },
    ]);
  });

  it("returns what isn't an address", () => {
    expect(parseInviteeText("a@example.com, jessie@")).toEqual({
      invitees: [{ email: "a@example.com", name: null }],
      invalid: ["jessie@"],
    });
  });
});

describe("parseInviteesCsv", () => {
  it("finds columns by header, in any order and among others", () => {
    expect(
      parseInviteesCsv(
        "Company,E-mail address,Full name\nAcme,Jessie@Example.com,Jessie Smith\nAcme,sam@example.com,",
      ),
    ).toEqual([
      { email: "jessie@example.com", name: "Jessie Smith" },
      { email: "sam@example.com", name: null },
    ]);
  });

  it("reads a file without a header", () => {
    expect(
      parseInviteesCsv("Jessie,jessie@example.com\nSam,sam@example.com"),
    ).toEqual([
      { email: "jessie@example.com", name: "Jessie" },
      { email: "sam@example.com", name: "Sam" },
    ]);
    expect(parseInviteesCsv("sam@example.com")).toEqual([
      { email: "sam@example.com", name: null },
    ]);
  });

  it("keeps invalid addresses and skips rows without one", () => {
    expect(
      parseInviteesCsv(
        "name,email\nJessie,jessie@\nSam,\nAlex,alex@example.com",
      ),
    ).toEqual([
      { email: "jessie@", name: "Jessie" },
      { email: "alex@example.com", name: "Alex" },
    ]);
  });

  it("tells a mistyped first address from an unknown header", () => {
    expect(parseInviteesCsv("Jessie,jessie@\nSam,sam@example.com")).toEqual([
      { email: "jessie@", name: "Jessie" },
      { email: "sam@example.com", name: "Sam" },
    ]);
    expect(parseInviteesCsv("Nombre,Correo\nSam,sam@example.com")).toEqual([
      { email: "sam@example.com", name: "Sam" },
    ]);
  });

  it("returns no one when no column holds addresses", () => {
    expect(parseInviteesCsv("name,phone\nJessie,123")).toEqual([]);
    expect(parseInviteesCsv("")).toEqual([]);
  });
});

describe("rankEmails", () => {
  const seen = (email: string, day: number) => ({
    email,
    lastSeenAt: new Date(Date.UTC(2026, 10, day)),
  });

  it("orders addresses by when they were last seen", () => {
    expect(
      rankEmails([
        seen("a@example.com", 1),
        seen("b@example.com", 3),
        seen("c@example.com", 2),
      ]),
    ).toEqual(["b@example.com", "c@example.com", "a@example.com"]);
  });

  it("lists an address once, whatever its case, by its latest use", () => {
    expect(
      rankEmails([
        seen("jessie@example.com", 1),
        seen("a@example.com", 2),
        seen("Jessie@Example.com", 3),
      ]),
    ).toEqual(["jessie@example.com", "a@example.com"]);
  });

  it("leaves out what participants entered that isn't an address", () => {
    expect(
      rankEmails([seen("", 3), seen("jessie", 2), seen("a@example.com", 1)]),
    ).toEqual(["a@example.com"]);
  });
});

describe("toInviteSuggestions", () => {
  const invite = (
    email: string,
    name: string | null,
    respondedAs: string | null = null,
  ) => ({
    email,
    name,
    participant: respondedAs ? { name: respondedAs } : null,
  });

  it("keeps the order of the addresses", () => {
    expect(
      toInviteSuggestions({
        emails: ["b@example.com", "a@example.com"],
        contacts: [],
        invites: [invite("a@example.com", "A"), invite("b@example.com", "B")],
        participants: [],
      }),
    ).toEqual([
      { email: "b@example.com", name: "B", source: "past_invitee" },
      { email: "a@example.com", name: "A", source: "past_invitee" },
    ]);
  });

  it("prefers the latest name a host gave, whatever the address's case", () => {
    expect(
      toInviteSuggestions({
        emails: ["jessie@example.com"],
        contacts: [],
        invites: [
          invite("jessie@example.com", null, "jess"),
          invite("JESSIE@example.com", "Jessie Smith"),
          invite("jessie@example.com", "Old Name"),
        ],
        participants: [{ email: "Jessie@example.com", name: "J" }],
      }),
    ).toEqual([
      {
        email: "jessie@example.com",
        name: "Jessie Smith",
        source: "past_invitee",
      },
    ]);
  });

  it("lists a contact under their saved name, whatever other polls called them", () => {
    expect(
      toInviteSuggestions({
        emails: ["jessie@example.com", "a@example.com"],
        contacts: [{ email: "Jessie@example.com", name: "Jessie Smith" }],
        invites: [invite("jessie@example.com", "jess")],
        participants: [{ email: "a@example.com", name: "Alex" }],
      }),
    ).toEqual([
      { email: "jessie@example.com", name: "Jessie Smith", source: "contact" },
      { email: "a@example.com", name: "Alex", source: "past_participant" },
    ]);
  });

  it("falls back to the name on a response, then to none", () => {
    expect(
      toInviteSuggestions({
        emails: ["a@example.com", "b@example.com"],
        contacts: [],
        invites: [
          invite("a@example.com", null),
          invite("a@example.com", null, "Alex"),
          invite("b@example.com", null),
        ],
        participants: [],
      }),
    ).toEqual([
      { email: "a@example.com", name: "Alex", source: "past_invitee" },
      { email: "b@example.com", name: null, source: "past_invitee" },
    ]);
  });

  it("takes someone who was never invited from their latest response", () => {
    expect(
      toInviteSuggestions({
        emails: ["a@example.com"],
        contacts: [],
        invites: [],
        participants: [
          { email: "A@example.com", name: "Alex Kim" },
          { email: "a@example.com", name: "alex" },
        ],
      }),
    ).toEqual([
      { email: "a@example.com", name: "Alex Kim", source: "past_participant" },
    ]);
  });

  it("shortens a response's name to what an invite can hold", () => {
    const [suggestion] = toInviteSuggestions({
      emails: ["a@example.com"],
      contacts: [],
      invites: [],
      participants: [{ email: "a@example.com", name: "x".repeat(150) }],
    });
    expect(suggestion?.name).toHaveLength(100);
  });
});
