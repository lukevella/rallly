import { describe, expect, it } from "vitest";
import { startOfUtcMonth } from "@/features/api-keys/quota/utils";
import { FREE_EMAIL_INVITES_SINCE } from "./constants";
import type { BallotSource } from "./types";
import {
  availableCount,
  derivePollInviteStatus,
  getEmailInviteLimit,
  getPollInvitePath,
  groupBallotOptions,
  isOptionPast,
  nextVote,
  optionBreakdown,
  parseInviteesCsv,
  parseInviteeText,
  projectBallot,
  rankEmails,
  toEmailInviteUsage,
  toInviteSuggestions,
} from "./utils";

describe("derivePollInviteStatus", () => {
  it("is sent when nothing has happened", () => {
    expect(
      derivePollInviteStatus({ openedAt: null, participantId: null }),
    ).toBe("sent");
  });

  it("is opened once the invite link was followed", () => {
    expect(
      derivePollInviteStatus({
        openedAt: new Date("2026-09-03T10:00:00Z"),
        participantId: null,
      }),
    ).toBe("opened");
  });

  it("is responded once a participant is joined, even without an open", () => {
    expect(
      derivePollInviteStatus({ openedAt: null, participantId: "p1" }),
    ).toBe("responded");
  });

  it("responded wins over opened", () => {
    expect(
      derivePollInviteStatus({
        openedAt: new Date("2026-09-03T10:00:00Z"),
        participantId: "p1",
      }),
    ).toBe("responded");
  });
});

describe("getPollInvitePath", () => {
  it("builds the per invitee path the email and the host copy share", () => {
    expect(getPollInvitePath({ pollId: "poll1", token: "AbC123" })).toBe(
      "/invite/poll1?token=AbC123",
    );
  });
});

function ballotSource(overrides: Partial<BallotSource> = {}): BallotSource {
  return {
    pollId: "p1",
    status: "open",
    displayTimeZone: null,
    floating: false,
    hideParticipants: false,
    hideScores: false,
    allowTentativeVotes: true,
    requireParticipantEmail: false,
    options: [
      { id: "o1", startTime: new Date("2026-11-18T09:00:00Z"), duration: 60 },
      { id: "o2", startTime: new Date("2026-11-18T11:00:00Z"), duration: 60 },
    ],
    responses: [
      {
        id: "r1",
        name: "Ann",
        userId: "u1",
        createdAt: new Date("2026-11-02T00:00:00Z"),
        votes: { o1: "yes", o2: "ifNeedBe" },
      },
      {
        id: "r2",
        name: "Bob",
        userId: null,
        createdAt: new Date("2026-11-01T00:00:00Z"),
        votes: { o1: "no", o2: "yes" },
      },
    ],
    ...overrides,
  };
}

const anonymous = { userId: null, linkedResponseIds: [] };

describe("projectBallot", () => {
  it("only sends waitlist entries belonging to the viewer", () => {
    const source = ballotSource();
    const [first, second] = source.responses;
    if (!first || !second) throw new Error("expected responses");
    first.waitlistOptionIds = ["o1"];
    second.waitlistOptionIds = ["o2"];
    const ballot = projectBallot({
      source,
      viewer: { userId: "u1", linkedResponseIds: [] },
    });
    expect(ballot.ownResponses[0]?.waitlistOptionIds).toEqual(["o1"]);
    expect(JSON.stringify(ballot)).not.toContain('"waitlistOptionIds":["o2"]');
  });

  it("does not offer responses on an expired poll", () => {
    const source = ballotSource({ deadline: new Date(0) });
    expect(projectBallot({ source, viewer: anonymous }).canRespond).toBe(false);
  });
  it("marks responses owned by session user", () => {
    const ballot = projectBallot({
      source: ballotSource(),
      viewer: { userId: "u1", linkedResponseIds: [] },
    });
    expect(ballot.ownResponses.map((r) => r.id)).toEqual(["r1"]);
  });

  it("marks responses owned by link token", () => {
    const ballot = projectBallot({
      source: ballotSource(),
      viewer: { userId: null, linkedResponseIds: ["r2"] },
    });
    expect(ballot.ownResponses.map((r) => r.id)).toEqual(["r2"]);
  });

  it("puts the response an edit link names ahead of the viewer's newer ones", () => {
    const source = ballotSource();
    const [newest, older] = source.responses;
    if (!newest || !older) throw new Error("expected two responses");
    const ballot = projectBallot({
      source: {
        ...source,
        responses: [
          { ...newest, userId: "u1" },
          { ...older, userId: "u1" },
        ],
      },
      viewer: { userId: "u1", linkedResponseIds: [older.id] },
    });
    expect(ballot.ownResponses.map((r) => r.id)).toEqual([older.id, newest.id]);
  });

  it("tallies every answer with names", () => {
    const ballot = projectBallot({ source: ballotSource(), viewer: anonymous });
    expect(ballot.tallies).toEqual({
      responses: [
        { id: "r1", name: "Ann" },
        { id: "r2", name: "Bob" },
      ],
      votes: { o1: ["yes", "no"], o2: ["ifNeedBe", "yes"] },
    });
  });

  it("hides other names when participants are hidden", () => {
    const ballot = projectBallot({
      source: ballotSource({ hideParticipants: true }),
      viewer: { userId: "u1", linkedResponseIds: [] },
    });
    expect(ballot.tallies?.responses).toEqual([
      { id: "r1", name: "Ann" },
      { id: "r2", name: null },
    ]);
    expect(ballot.tallies?.votes.o2).toEqual(["ifNeedBe", "yes"]);
  });

  it("hides tallies until the viewer responds", () => {
    const source = ballotSource({ hideScores: true });
    expect(projectBallot({ source, viewer: anonymous }).tallies).toBeNull();
    expect(
      projectBallot({
        source,
        viewer: { userId: "u1", linkedResponseIds: [] },
      }).tallies,
    ).not.toBeNull();
  });

  it("leaks nothing when scores and participants are hidden", () => {
    const ballot = projectBallot({
      source: ballotSource({ hideScores: true, hideParticipants: true }),
      viewer: anonymous,
    });
    const payload = JSON.stringify(ballot);
    expect(payload).not.toContain("Ann");
    expect(payload).not.toContain("Bob");
  });

  it("reports date polls and closed polls", () => {
    const ballot = projectBallot({
      source: ballotSource({
        status: "closed",
        options: [
          {
            id: "o1",
            startTime: new Date("2026-11-18T00:00:00Z"),
            duration: 0,
          },
        ],
      }),
      viewer: anonymous,
    });
    expect(ballot.isDatePoll).toBe(true);
    expect(ballot.canRespond).toBe(false);
  });
});

describe("groupBallotOptions", () => {
  const timeSlots = [
    { id: "a", startTime: "2026-11-18T23:30:00.000Z", duration: 60 },
    { id: "b", startTime: "2026-11-19T01:00:00.000Z", duration: 60 },
  ];

  it("groups time slots by the viewer's day", () => {
    expect(
      groupBallotOptions({
        options: timeSlots,
        isDatePoll: false,
        timeZone: "Pacific/Auckland",
      }),
    ).toEqual([{ key: "2026-11-19", optionIds: ["a", "b"] }]);
    expect(
      groupBallotOptions({
        options: timeSlots,
        isDatePoll: false,
        timeZone: "UTC",
      }).map((group) => group.key),
    ).toEqual(["2026-11-18", "2026-11-19"]);
  });

  it("groups dates by month", () => {
    expect(
      groupBallotOptions({
        options: [
          { id: "a", startTime: "2026-11-30T00:00:00.000Z", duration: 0 },
          { id: "b", startTime: "2026-12-01T00:00:00.000Z", duration: 0 },
        ],
        isDatePoll: true,
        timeZone: "Pacific/Auckland",
      }).map((group) => group.key),
    ).toEqual(["2026-11", "2026-12"]);
  });
});

describe("availableCount", () => {
  const tallies = {
    responses: [
      { id: "r1", name: "Ann" },
      { id: "r2", name: "Bob" },
      { id: "r3", name: "Cy" },
    ],
    votes: {},
  };
  const votes = ["yes" as const, "ifNeedBe" as const, null];
  const base = { tallies, votes };

  it("replaces the active response with the live vote", () => {
    expect(
      availableCount({ ...base, activeResponseId: "r1", liveVote: "no" }),
    ).toBe(1);
    expect(
      availableCount({ ...base, activeResponseId: "r1", liveVote: "yes" }),
    ).toBe(2);
    expect(
      availableCount({ ...base, activeResponseId: null, liveVote: "yes" }),
    ).toBe(3);
  });

  it("does not count no", () => {
    expect(
      availableCount({
        tallies,
        votes: ["yes", "ifNeedBe", "no"],
        activeResponseId: null,
        liveVote: undefined,
      }),
    ).toBe(2);
  });
});

describe("optionBreakdown", () => {
  const tallies = {
    responses: [
      { id: "r1", name: "Ann" },
      { id: "r2", name: "Bob" },
      { id: "r3", name: "Cy" },
    ],
    votes: {},
  };
  const votes = ["no" as const, "ifNeedBe" as const, "yes" as const];

  it("orders yes, if need be, then no", () => {
    expect(
      optionBreakdown({
        tallies,
        votes,
        activeResponseId: null,
        liveVote: undefined,
        viewerName: "You",
      }).map((entry) => entry.name),
    ).toEqual(["Cy", "Bob", "Ann"]);
  });

  it("swaps the active response for the live vote", () => {
    expect(
      optionBreakdown({
        tallies,
        votes,
        activeResponseId: "r1",
        liveVote: "yes",
        viewerName: "Ann",
      }),
    ).toEqual([
      {
        responseId: "r1",
        name: "Ann",
        vote: "yes",
        viewer: { unsaved: true },
      },
      { responseId: "r3", name: "Cy", vote: "yes" },
      { responseId: "r2", name: "Bob", vote: "ifNeedBe" },
    ]);
  });

  it("marks the viewer saved while their answer matches the record", () => {
    expect(
      optionBreakdown({
        tallies,
        votes,
        activeResponseId: "r2",
        liveVote: "ifNeedBe",
        viewerName: "You",
      }).find((entry) => entry.viewer)?.viewer,
    ).toEqual({ unsaved: false });
  });

  it("adds a first time viewer once they answer", () => {
    expect(
      optionBreakdown({
        tallies,
        votes,
        activeResponseId: null,
        liveVote: "no",
        viewerName: "You",
      }),
    ).toHaveLength(4);
  });

  it("lists responses with no answer to the option last", () => {
    expect(
      optionBreakdown({
        tallies,
        votes: [null, "yes", null],
        activeResponseId: null,
        liveVote: undefined,
        viewerName: "You",
      }).map((entry) => [entry.name, entry.vote]),
    ).toEqual([
      ["Bob", "yes"],
      ["Ann", null],
      ["Cy", null],
    ]);
  });
});

describe("isOptionPast", () => {
  const now = new Date("2026-11-18T12:00:00.000Z");

  it("compares a zoned slot's start with now", () => {
    const base = {
      isDatePoll: false,
      isFloating: false,
      now,
      viewerTimeZone: "UTC",
    };
    expect(
      isOptionPast({ ...base, startTime: "2026-11-18T11:59:00.000Z" }),
    ).toBe(true);
    expect(
      isOptionPast({ ...base, startTime: "2026-11-18T12:30:00.000Z" }),
    ).toBe(false);
  });

  it("reads a floating slot as a wall time in the viewer's zone", () => {
    // 13:00 wall time; it is 07:00 in New York, so still to come there.
    const option = {
      startTime: "2026-11-18T13:00:00.000Z",
      isDatePoll: false,
      isFloating: true,
      now,
    };
    expect(
      isOptionPast({ ...option, viewerTimeZone: "America/New_York" }),
    ).toBe(false);
    // It is 21:00 in Tokyo, so it has passed there.
    expect(isOptionPast({ ...option, viewerTimeZone: "Asia/Tokyo" })).toBe(
      true,
    );
  });

  it("treats a date as past only once that day has ended for the viewer", () => {
    const base = { isDatePoll: true, isFloating: true, now };
    // Already the 19th in Kiritimati, still the 18th in New York.
    expect(
      isOptionPast({
        ...base,
        startTime: "2026-11-18T00:00:00.000Z",
        viewerTimeZone: "Pacific/Kiritimati",
      }),
    ).toBe(true);
    expect(
      isOptionPast({
        ...base,
        startTime: "2026-11-18T00:00:00.000Z",
        viewerTimeZone: "America/New_York",
      }),
    ).toBe(false);
  });
});

describe("nextVote", () => {
  it("cycles yes, if need be, no", () => {
    expect(nextVote(undefined, true)).toBe("yes");
    expect(nextVote("yes", true)).toBe("ifNeedBe");
    expect(nextVote("ifNeedBe", true)).toBe("no");
    expect(nextVote("no", true)).toBe("yes");
  });

  it("skips if need be when the poll disallows it", () => {
    expect(nextVote("yes", false)).toBe("no");
    expect(nextVote("no", false)).toBe("yes");
  });
});

describe("getEmailInviteLimit", () => {
  it("has no limit on Pro", () => {
    expect(getEmailInviteLimit({ tier: "pro" })).toBeNull();
  });

  it("gives free users 10 invites", () => {
    expect(getEmailInviteLimit({ tier: "hobby" })).toBe(10);
  });
});

describe("toEmailInviteUsage", () => {
  it("never reports more used than the limit", () => {
    expect(toEmailInviteUsage({ used: 12, limit: 10 })).toEqual({
      used: 10,
      limit: 10,
    });
  });

  it("has nothing to show without a positive limit", () => {
    expect(toEmailInviteUsage({ used: 3, limit: null })).toBeNull();
    expect(toEmailInviteUsage({ used: 0, limit: 0 })).toBeNull();
  });
});

describe("FREE_EMAIL_INVITES_SINCE", () => {
  it("is the first of a UTC month, like the usage it is compared with", () => {
    expect(startOfUtcMonth(FREE_EMAIL_INVITES_SINCE)).toEqual(
      FREE_EMAIL_INVITES_SINCE,
    );
  });
});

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

  it("falls back to the name on a response, then to none", () => {
    expect(
      toInviteSuggestions({
        emails: ["a@example.com", "b@example.com"],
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
      invites: [],
      participants: [{ email: "a@example.com", name: "x".repeat(150) }],
    });
    expect(suggestion?.name).toHaveLength(100);
  });
});
