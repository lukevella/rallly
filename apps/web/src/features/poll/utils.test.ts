import { describe, expect, it } from "vitest";
import {
  bestOptionIds,
  convertWallTimes,
  filterCommentsForViewer,
  filterParticipantsByVote,
  getChosenOptionRank,
  getEventTimeZone,
  getFinalizeTiming,
  getLegacyDateOptionFixes,
  getManagedPollIdFromPath,
  getOptionChanges,
  getResultsVisibility,
  getStoredOptionDate,
  normalizeEmail,
  pollEventProperties,
  rankOptionsByPopularity,
  resolveEditedPollZones,
  resolveHideParticipants,
  resolvePollViewTimeZone,
  resolvePrivacySettings,
  resolveResultsVisibilityInput,
  summarizeNotifySelection,
  toAvailabilitySpans,
  toCreatedPollTimes,
  toResultsVisibilityColumns,
} from "./utils";

const _participant = (
  id: string,
  overrides: Partial<{
    userId: string | null;
    note: string | null;
    email: string | null;
  }> = {},
) => ({
  id,
  name: `Name ${id}`,
  email: overrides.email ?? `${id}@example.com`,
  userId: overrides.userId ?? null,
  note: overrides.note ?? `Note ${id}`,
  image: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  token: `token-${id}`,
  votes: [{ optionId: "opt-1", type: "yes" as const }],
});

describe("results visibility", () => {
  it.each([
    "always",
    "afterResponse",
    "never",
  ] as const)("reads back %s from the columns it is stored in", (visibility) => {
    expect(getResultsVisibility(toResultsVisibilityColumns(visibility))).toBe(
      visibility,
    );
  });

  it("follows hideScores when older code wrote only that column", () => {
    expect(
      getResultsVisibility({ hideScores: true, resultsVisibility: "always" }),
    ).toBe("afterResponse");
    expect(
      getResultsVisibility({
        hideScores: false,
        resultsVisibility: "afterResponse",
      }),
    ).toBe("always");
  });

  it("stays never when older code turned hideScores off", () => {
    expect(
      getResultsVisibility({ hideScores: false, resultsVisibility: "never" }),
    ).toBe("never");
  });

  it("maps the boolean input", () => {
    expect(resolveResultsVisibilityInput({ hideScores: true })).toBe(
      "afterResponse",
    );
    expect(resolveResultsVisibilityInput({ hideScores: false })).toBe("always");
    expect(resolveResultsVisibilityInput({})).toBeUndefined();
  });

  it("prefers resultsVisibility over the boolean", () => {
    expect(
      resolveResultsVisibilityInput({
        resultsVisibility: "never",
        hideScores: false,
      }),
    ).toBe("never");
  });

  it.each([
    true,
    false,
  ])("does not expose a fully hidden poll when the boolean is sent as %s", (hideScores) => {
    expect(
      resolveResultsVisibilityInput({ hideScores, current: "never" }),
    ).toBe("never");
  });

  it("leaves never when a visibility is sent", () => {
    expect(
      resolveResultsVisibilityInput({
        resultsVisibility: "always",
        current: "never",
      }),
    ).toBe("always");
  });

  it("always hides names when results are never shown", () => {
    expect(
      resolveHideParticipants({
        resultsVisibility: "never",
        hideParticipants: false,
      }),
    ).toBe(true);
    expect(
      resolveHideParticipants({
        resultsVisibility: "afterResponse",
        hideParticipants: false,
      }),
    ).toBe(false);
  });

  it.each([
    ["always", false, false],
    ["always", true, true],
    ["never", false, true],
  ] as const)("saves comments off when names are hidden (%s, %s)", (resultsVisibility, hideParticipants, off) => {
    expect(
      resolvePrivacySettings({
        resultsVisibility,
        hideParticipants,
        disableComments: false,
      }),
    ).toEqual({ hideParticipants: off, disableComments: off });
  });
});

describe("filterCommentsForViewer", () => {
  const comments = [
    {
      id: "1",
      content: "a",
      authorName: "A",
      userId: "user-1",
      createdAt: new Date(),
    },
    {
      id: "2",
      content: "b",
      authorName: "B",
      userId: "user-2",
      createdAt: new Date(),
    },
  ];

  it("returns every comment when participants are visible", () => {
    expect(
      filterCommentsForViewer({
        comments,
        viewerUserId: null,
        hideParticipants: false,
      }),
    ).toHaveLength(2);
  });

  it("returns nothing to an anonymous viewer when participants are hidden", () => {
    expect(
      filterCommentsForViewer({
        comments,
        viewerUserId: null,
        hideParticipants: true,
      }),
    ).toEqual([]);
  });

  it("returns only the viewer's comments when participants are hidden", () => {
    expect(
      filterCommentsForViewer({
        comments,
        viewerUserId: "user-2",
        hideParticipants: true,
      }).map((c) => c.id),
    ).toEqual(["2"]);
  });
});

describe("filterParticipantsByVote", () => {
  it("keeps participants who cast the given vote on the option", () => {
    const result = filterParticipantsByVote(
      [
        { id: "a", votes: [{ optionId: "opt-1", type: "yes" as const }] },
        { id: "b", votes: [{ optionId: "opt-1", type: "no" as const }] },
      ],
      "opt-1",
      "yes",
    );
    expect(result.map((p) => p.id)).toEqual(["a"]);
  });
});

describe("toAvailabilitySpans", () => {
  const at = (iso: string) => new Date(iso);

  it("drops no, makes ifNeedBe a modifier, and orders by option start", () => {
    expect(
      toAvailabilitySpans({
        kind: "time",
        votes: [
          {
            type: "no",
            option: { startTime: at("2026-10-03T09:00:00Z"), duration: 30 },
          },
          {
            type: "ifNeedBe",
            option: { startTime: at("2026-10-02T09:00:00Z"), duration: 45 },
          },
          {
            type: "yes",
            option: { startTime: at("2026-10-01T09:00:00Z"), duration: 30 },
          },
        ],
      }),
    ).toEqual([
      {
        start: "2026-10-01T09:00:00.000Z",
        end: "2026-10-01T09:30:00.000Z",
        allDay: false,
        modifiers: [],
      },
      {
        start: "2026-10-02T09:00:00.000Z",
        end: "2026-10-02T09:45:00.000Z",
        allDay: false,
        modifiers: ["ifNeedBe"],
      },
    ]);
  });

  it("spans the whole UTC day for a date poll", () => {
    expect(
      toAvailabilitySpans({
        kind: "date",
        votes: [
          {
            type: "yes",
            option: { startTime: at("2026-10-01T00:00:00Z"), duration: 0 },
          },
        ],
      }),
    ).toEqual([
      {
        start: "2026-10-01T00:00:00.000Z",
        end: "2026-10-02T00:00:00.000Z",
        allDay: true,
        modifiers: [],
      },
    ]);
  });
});

describe("rankOptionsByPopularity", () => {
  const options = [
    { id: "a", startTime: new Date("2026-03-01T10:00:00Z"), duration: 60 },
    { id: "b", startTime: new Date("2026-03-02T10:00:00Z"), duration: 60 },
    { id: "c", startTime: new Date("2026-03-03T10:00:00Z"), duration: 60 },
  ];
  const vote = (optionId: string, type: "yes" | "ifNeedBe" | "no") => ({
    optionId,
    type,
  });

  it("orders by yes plus ifNeedBe, then yes, then ifNeedBe", () => {
    const participants = [
      {
        id: "p1",
        votes: [vote("a", "no"), vote("b", "yes"), vote("c", "yes")],
      },
      {
        id: "p2",
        votes: [vote("a", "yes"), vote("b", "ifNeedBe"), vote("c", "yes")],
      },
      {
        id: "p3",
        votes: [vote("a", "yes"), vote("b", "yes"), vote("c", "no")],
      },
    ];

    const ranked = rankOptionsByPopularity({ options, participants });

    expect(ranked.map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(ranked[0].votes).toEqual({
      yes: ["p1", "p3"],
      ifNeedBe: ["p2"],
      no: [],
    });
  });

  it("keeps option order for ties", () => {
    const ranked = rankOptionsByPopularity({ options, participants: [] });
    expect(ranked.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("ignores votes for options that no longer exist", () => {
    const participants = [{ id: "p1", votes: [vote("gone", "yes")] }];
    const ranked = rankOptionsByPopularity({ options, participants });
    expect(ranked.every((r) => r.votes.yes.length === 0)).toBe(true);
  });
});

describe("getChosenOptionRank", () => {
  const options = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const participants = [
    {
      id: "p1",
      votes: [
        { optionId: "a", type: "yes" as const },
        { optionId: "b", type: "yes" as const },
        { optionId: "c", type: "no" as const },
      ],
    },
  ];

  it("ranks a joint winner first and tied", () => {
    expect(
      getChosenOptionRank({ options, participants, optionId: "b" }),
    ).toEqual({ chosen_rank: 1, chosen_tied: true, option_count: 3 });
  });

  it("ranks an option below the winners after all of them", () => {
    expect(
      getChosenOptionRank({ options, participants, optionId: "c" }),
    ).toEqual({ chosen_rank: 3, chosen_tied: false, option_count: 3 });
  });

  it("returns no rank for an option that is not in the poll", () => {
    expect(
      getChosenOptionRank({ options, participants, optionId: "gone" }),
    ).toEqual({ chosen_rank: null, chosen_tied: false, option_count: 3 });
  });
});

describe("getFinalizeTiming", () => {
  const now = new Date("2026-10-13T12:00:00Z");

  it("counts hours ahead for a zoned time", () => {
    expect(
      getFinalizeTiming({
        start: new Date("2026-10-14T12:00:00Z"),
        end: new Date("2026-10-14T13:00:00Z"),
        allDay: false,
        timeZone: "Europe/London",
        now,
      }),
    ).toEqual({ hours_to_start: 24, is_past: false, floating_time: false });
  });

  it("marks a zoned time past as soon as it starts", () => {
    expect(
      getFinalizeTiming({
        start: new Date("2026-10-13T11:00:00Z"),
        end: new Date("2026-10-13T12:00:00Z"),
        allDay: false,
        timeZone: "Europe/London",
        now,
      }).is_past,
    ).toBe(true);
  });

  it("keeps a floating time open until it has passed in every zone", () => {
    const timing = getFinalizeTiming({
      start: new Date("2026-10-13T11:00:00Z"),
      end: new Date("2026-10-13T12:00:00Z"),
      allDay: false,
      timeZone: null,
      now,
    });
    expect(timing.is_past).toBe(false);
    expect(timing.floating_time).toBe(true);
  });

  it("treats today's all-day date as not past", () => {
    expect(
      getFinalizeTiming({
        start: new Date("2026-10-13T00:00:00Z"),
        end: new Date("2026-10-14T00:00:00Z"),
        allDay: true,
        timeZone: null,
        now,
      }).is_past,
    ).toBe(false);
  });

  it("treats an all-day date that ended everywhere as past", () => {
    expect(
      getFinalizeTiming({
        start: new Date("2026-10-11T00:00:00Z"),
        end: new Date("2026-10-12T00:00:00Z"),
        allDay: true,
        timeZone: null,
        now,
      }).is_past,
    ).toBe(true);
  });
});

describe("summarizeNotifySelection", () => {
  const voter = (
    id: string,
    type: "yes" | "ifNeedBe" | "no" | null,
    email: string | null = `${id}@example.com`,
  ) => ({
    id,
    email,
    votes: type ? [{ optionId: "opt-1", type }] : [],
  });

  const participants = [
    voter("a", "yes"),
    voter("b", "yes"),
    voter("c", "ifNeedBe"),
    voter("d", "no"),
    voter("e", null),
    voter("f", "yes", null),
  ];

  it("counts eligible and selected participants by vote", () => {
    expect(
      summarizeNotifySelection({
        participants,
        optionId: "opt-1",
        notifyParticipantIds: ["a", "c"],
      }),
    ).toEqual({
      notify_eligible_yes: 2,
      notify_eligible_if_need_be: 1,
      notify_eligible_no: 1,
      notify_eligible_no_response: 1,
      notify_selected_yes: 1,
      notify_selected_if_need_be: 1,
      notify_selected_no: 0,
      notify_selected_no_response: 0,
      notify_selection_changed: true,
    });
  });

  it("reports an untouched selection when everyone with an email is selected", () => {
    const summary = summarizeNotifySelection({
      participants,
      optionId: "opt-1",
      notifyParticipantIds: ["a", "b", "c", "d", "e"],
    });
    expect(summary.notify_selection_changed).toBe(false);
  });

  it("ignores participants without an email even when selected", () => {
    const summary = summarizeNotifySelection({
      participants,
      optionId: "opt-1",
      notifyParticipantIds: ["a", "b", "c", "d", "e", "f"],
    });
    expect(summary.notify_selected_yes).toBe(2);
    expect(summary.notify_selection_changed).toBe(false);
  });

  it("counts participants sharing an address under their own vote", () => {
    const summary = summarizeNotifySelection({
      participants: [
        voter("h", "yes", "Shared@example.com"),
        voter("i", "no", "shared@example.com"),
      ],
      optionId: "opt-1",
      notifyParticipantIds: ["h"],
    });
    expect(summary.notify_selected_yes).toBe(1);
    expect(summary.notify_selected_no).toBe(0);
    expect(summary.notify_selection_changed).toBe(true);
  });

  it("buckets votes on other options as no response", () => {
    const summary = summarizeNotifySelection({
      participants: [
        {
          id: "g",
          email: "g@example.com",
          votes: [{ optionId: "opt-2", type: "yes" as const }],
        },
      ],
      optionId: "opt-1",
      notifyParticipantIds: ["g"],
    });
    expect(summary.notify_eligible_no_response).toBe(1);
    expect(summary.notify_selected_no_response).toBe(1);
  });
});

describe("pollEventProperties", () => {
  it("joins the event to the poll and its space", () => {
    expect(pollEventProperties({ pollId: "p1", spaceId: "s1" })).toEqual({
      poll_id: "p1",
      $groups: { poll: "p1", space: "s1" },
    });
  });

  it("omits the space group when the poll has no space", () => {
    expect(pollEventProperties({ pollId: "p1", spaceId: null })).toEqual({
      poll_id: "p1",
      $groups: { poll: "p1" },
    });
  });
});

describe("bestOptionIds", () => {
  const option = (id: string, yes: number, ifNeedBe: number) => ({
    id,
    votes: {
      yes: Array.from({ length: yes }, (_, i) => `y${i}`),
      ifNeedBe: Array.from({ length: ifNeedBe }, (_, i) => `m${i}`),
      no: [],
    },
  });

  it("prefers all yes over the same availability with if need be", () => {
    const ids = bestOptionIds([
      option("a", 4, 0),
      option("b", 3, 1),
      option("c", 4, 0),
    ]);
    expect([...ids].sort()).toEqual(["a", "c"]);
  });

  it("ranks availability above yes votes", () => {
    const ids = bestOptionIds([option("a", 3, 0), option("b", 2, 2)]);
    expect([...ids]).toEqual(["b"]);
  });

  it("is empty when no one is available", () => {
    expect(bestOptionIds([option("a", 0, 0)]).size).toBe(0);
    expect(bestOptionIds([]).size).toBe(0);
  });
});

describe("resolvePollViewTimeZone", () => {
  it("returns UTC for floating polls regardless of zones", () => {
    expect(
      resolvePollViewTimeZone({
        floating: true,
        displayTimeZone: "Europe/London",
        viewerTimeZone: "Asia/Tokyo",
      }),
    ).toEqual({ timeZone: "UTC", pinned: false, floating: true });
  });

  it("returns the display zone when pinned", () => {
    expect(
      resolvePollViewTimeZone({
        floating: false,
        displayTimeZone: "Europe/London",
        viewerTimeZone: "Asia/Tokyo",
      }),
    ).toEqual({ timeZone: "Europe/London", pinned: true, floating: false });
  });

  it("returns the viewer zone when not pinned", () => {
    expect(
      resolvePollViewTimeZone({
        floating: false,
        displayTimeZone: null,
        viewerTimeZone: "Asia/Tokyo",
      }),
    ).toEqual({ timeZone: "Asia/Tokyo", pinned: false, floating: false });
  });
});

describe("toCreatedPollTimes", () => {
  const slot = { startDate: "2027-03-01T09:00", endDate: "2027-03-01T10:00" };

  it("converts a wall time in London to its instant", () => {
    expect(
      toCreatedPollTimes({
        options: [slot],
        timeZone: "Europe/London",
        displayTimeZone: "Europe/London",
      }),
    ).toEqual({
      kind: "time",
      timeZone: "Europe/London",
      displayTimeZone: "Europe/London",
      options: [{ startTime: new Date("2027-03-01T09:00:00Z"), duration: 60 }],
    });
  });

  it("converts a wall time in New York to its instant", () => {
    expect(
      toCreatedPollTimes({
        options: [slot],
        timeZone: "America/New_York",
        displayTimeZone: null,
      }),
    ).toEqual({
      kind: "time",
      timeZone: "America/New_York",
      displayTimeZone: null,
      options: [{ startTime: new Date("2027-03-01T14:00:00Z"), duration: 60 }],
    });
  });

  it("rejects a time poll with no zone", () => {
    expect(
      toCreatedPollTimes({
        options: [slot],
        timeZone: null,
        displayTimeZone: null,
      }),
    ).toBeNull();
  });

  it("stores a date-only poll at UTC midnight with no zones", () => {
    expect(
      toCreatedPollTimes({
        options: [{ startDate: "2027-03-01" }],
        timeZone: "America/New_York",
        displayTimeZone: "America/New_York",
      }),
    ).toEqual({
      kind: "date",
      timeZone: null,
      displayTimeZone: null,
      options: [{ startTime: new Date("2027-03-01T00:00:00Z"), duration: 0 }],
    });
  });
});

describe("resolveEditedPollZones", () => {
  const zoned = {
    timeZone: "Europe/London",
    displayTimeZone: "Europe/London",
    floating: false,
  };
  const floatingPoll = {
    timeZone: null,
    displayTimeZone: null,
    floating: true,
  };

  it("keeps the stored entry and display zones when the edit omits them", () => {
    expect(
      resolveEditedPollZones({
        kind: "time",
        prior: zoned,
        input: { timeZone: undefined, displayTimeZone: undefined },
      }),
    ).toMatchObject({
      timeZone: "Europe/London",
      displayTimeZone: "Europe/London",
      floating: false,
    });
  });

  it("rejects dropping the zone of a poll that isn't floating", () => {
    expect(
      resolveEditedPollZones({
        kind: "time",
        prior: zoned,
        input: { timeZone: null, displayTimeZone: null },
      }),
    ).toBeNull();
  });

  it("keeps a floating poll floating while it has no zone", () => {
    expect(
      resolveEditedPollZones({
        kind: "time",
        prior: floatingPoll,
        input: { timeZone: null, displayTimeZone: "Europe/London" },
      }),
    ).toMatchObject({ timeZone: null, displayTimeZone: null, floating: true });
  });

  it("ends floating when a floating poll is given a zone", () => {
    expect(
      resolveEditedPollZones({
        kind: "time",
        prior: floatingPoll,
        input: { timeZone: "Europe/London", displayTimeZone: null },
      }),
    ).toMatchObject({
      timeZone: "Europe/London",
      displayTimeZone: null,
      floating: false,
    });
  });

  it("flags the edit that gives a floating poll a zone", () => {
    expect(
      resolveEditedPollZones({
        kind: "time",
        prior: floatingPoll,
        input: { timeZone: "Europe/London", displayTimeZone: null },
      })?.endsFloating,
    ).toBe(true);
  });

  it("doesn't flag edits that leave floating unchanged", () => {
    expect(
      resolveEditedPollZones({
        kind: "time",
        prior: floatingPoll,
        input: { timeZone: null, displayTimeZone: null },
      })?.endsFloating,
    ).toBe(false);
    expect(
      resolveEditedPollZones({
        kind: "time",
        prior: zoned,
        input: { timeZone: "Asia/Tokyo", displayTimeZone: null },
      })?.endsFloating,
    ).toBe(false);
  });

  it("doesn't flag a floating poll turned into a date poll", () => {
    expect(
      resolveEditedPollZones({
        kind: "date",
        prior: floatingPoll,
        input: { timeZone: "Europe/London", displayTimeZone: null },
      })?.endsFloating,
    ).toBe(false);
  });

  it("clears both zones for a date-only poll", () => {
    expect(
      resolveEditedPollZones({
        kind: "date",
        prior: zoned,
        input: { timeZone: "Europe/London", displayTimeZone: "Europe/London" },
      }),
    ).toMatchObject({ timeZone: null, displayTimeZone: null, floating: false });
  });

  it("compares display zones for the activity of a poll that isn't floating", () => {
    expect(
      resolveEditedPollZones({
        kind: "time",
        prior: zoned,
        input: { timeZone: "Asia/Tokyo", displayTimeZone: null },
      })?.activity,
    ).toEqual({ from: "Europe/London", to: null });
  });

  it("compares entry zones for the activity of a floating poll", () => {
    expect(
      resolveEditedPollZones({
        kind: "time",
        prior: floatingPoll,
        input: { timeZone: "Asia/Tokyo", displayTimeZone: "Asia/Tokyo" },
      })?.activity,
    ).toEqual({ from: null, to: "Asia/Tokyo" });
  });
});

describe("getStoredOptionDate", () => {
  it("reads a UTC midnight option as its UTC date", () => {
    expect(
      getStoredOptionDate(new Date("2027-01-01T00:00:00Z"), "America/New_York"),
    ).toBe("2027-01-01");
  });

  it("reads a legacy zone midnight option in the poll's zone", () => {
    expect(
      getStoredOptionDate(new Date("2026-12-31T15:00:00Z"), "Asia/Tokyo"),
    ).toBe("2027-01-01");
  });
});

describe("getLegacyDateOptionFixes", () => {
  it("moves legacy zone midnight options to UTC midnight on the same date", () => {
    expect(
      getLegacyDateOptionFixes(
        [
          {
            id: "legacy",
            startTime: new Date("2026-12-31T15:00:00Z"),
            duration: 0,
          },
          {
            id: "utc",
            startTime: new Date("2027-01-02T00:00:00Z"),
            duration: 0,
          },
        ],
        "Asia/Tokyo",
      ),
    ).toEqual([{ id: "legacy", startTime: new Date("2027-01-01T00:00:00Z") }]);
  });

  it("leaves options alone when the poll had no zone", () => {
    expect(
      getLegacyDateOptionFixes(
        [{ id: "a", startTime: new Date("2026-12-31T15:00:00Z"), duration: 0 }],
        null,
      ),
    ).toEqual([]);
  });
});

describe("getOptionChanges", () => {
  it("keeps a legacy zone midnight date option the form left alone", () => {
    expect(
      getOptionChanges({
        storedOptions: [
          { id: "a", startTime: new Date("2026-12-31T15:00:00Z"), duration: 0 },
        ],
        formOptions: [{ type: "date", date: "2027-01-01" }],
        entryZone: "Asia/Tokyo",
        floating: false,
        pollTimeZone: "Asia/Tokyo",
      }),
    ).toEqual({ optionsToDelete: [], optionsToAdd: [] });
  });

  const storedOptions = [
    { id: "a", startTime: new Date("2027-03-01T09:00:00Z"), duration: 60 },
    { id: "b", startTime: new Date("2027-03-02T09:00:00Z"), duration: 60 },
  ];

  it("keeps every option of a poll whose entry zone changed by conversion", () => {
    expect(
      getOptionChanges({
        storedOptions,
        formOptions: [
          {
            type: "timeSlot",
            start: "2027-03-01T10:00:00",
            end: "2027-03-01T11:00:00",
          },
          {
            type: "timeSlot",
            start: "2027-03-02T10:00:00",
            end: "2027-03-02T11:00:00",
          },
        ],
        entryZone: "Europe/Madrid",
        floating: false,
      }),
    ).toEqual({ optionsToDelete: [], optionsToAdd: [] });
  });

  it("touches only the options the organizer edited", () => {
    expect(
      getOptionChanges({
        storedOptions,
        formOptions: [
          {
            type: "timeSlot",
            start: "2027-03-01T09:00:00",
            end: "2027-03-01T10:00:00",
          },
          {
            type: "timeSlot",
            start: "2027-03-03T09:00:00",
            end: "2027-03-03T10:00:00",
          },
        ],
        entryZone: "Europe/London",
        floating: false,
      }),
    ).toEqual({
      optionsToDelete: ["b"],
      optionsToAdd: ["2027-03-03T09:00:00/2027-03-03T10:00:00"],
    });
  });

  it("reads date options at UTC midnight whatever the entry zone", () => {
    expect(
      getOptionChanges({
        storedOptions: [
          { id: "a", startTime: new Date("2027-03-01T00:00:00Z"), duration: 0 },
        ],
        formOptions: [{ type: "date", date: "2027-03-01" }],
        entryZone: "America/New_York",
        floating: false,
      }),
    ).toEqual({ optionsToDelete: [], optionsToAdd: [] });
  });

  it("compares a floating poll that stays floating as wall times", () => {
    expect(
      getOptionChanges({
        storedOptions,
        formOptions: [
          {
            type: "timeSlot",
            start: "2027-03-01T09:00:00",
            end: "2027-03-01T10:00:00",
          },
          {
            type: "timeSlot",
            start: "2027-03-02T09:00:00",
            end: "2027-03-02T10:00:00",
          },
        ],
        entryZone: null,
        floating: true,
      }),
    ).toEqual({ optionsToDelete: [], optionsToAdd: [] });
  });

  describe("with identical stored options", () => {
    const slot = (hour: string, nextHour: string) =>
      ({
        type: "timeSlot",
        start: `2027-03-01T${hour}:00:00`,
        end: `2027-03-01T${nextHour}:00:00`,
      }) as const;
    const changes = (formOptions: ReturnType<typeof slot>[]) =>
      getOptionChanges({
        storedOptions: [storedOptions[0], { ...storedOptions[0], id: "copy" }],
        formOptions,
        entryZone: "Europe/London",
        floating: false,
      });
    const stored = slot("09", "10");

    it("keeps both while the form has both", () => {
      expect(changes([stored, stored])).toEqual({
        optionsToDelete: [],
        optionsToAdd: [],
      });
    });

    it("deletes the later one when the form has one left", () => {
      expect(changes([stored])).toEqual({
        optionsToDelete: ["copy"],
        optionsToAdd: [],
      });
    });

    it("replaces one when the form moved it", () => {
      expect(changes([slot("14", "15"), stored])).toEqual({
        optionsToDelete: ["copy"],
        optionsToAdd: ["2027-03-01T14:00:00/2027-03-01T15:00:00"],
      });
    });
  });

  it("re-stores every option of a floating poll given a zone", () => {
    expect(
      getOptionChanges({
        storedOptions,
        formOptions: [
          {
            type: "timeSlot",
            start: "2027-03-01T09:00:00",
            end: "2027-03-01T10:00:00",
          },
          {
            type: "timeSlot",
            start: "2027-03-02T09:00:00",
            end: "2027-03-02T10:00:00",
          },
        ],
        entryZone: "Europe/London",
        floating: true,
      }),
    ).toEqual({
      optionsToDelete: ["a", "b"],
      optionsToAdd: [
        "2027-03-01T09:00:00/2027-03-01T10:00:00",
        "2027-03-02T09:00:00/2027-03-02T10:00:00",
      ],
    });
  });
});

describe("convertWallTimes", () => {
  it("moves time slots to the same instants in another zone", () => {
    expect(
      convertWallTimes({
        options: [
          {
            type: "timeSlot",
            start: "2027-03-01T09:00:00",
            end: "2027-03-01T10:00:00",
          },
        ],
        fromZone: "Europe/London",
        toZone: "Europe/Madrid",
      }),
    ).toEqual([
      {
        type: "timeSlot",
        start: "2027-03-01T10:00:00",
        end: "2027-03-01T11:00:00",
      },
    ]);
  });

  it("keeps the wall duration of a slot spanning a clock change", () => {
    expect(
      convertWallTimes({
        options: [
          {
            type: "timeSlot",
            start: "2027-03-28T00:30:00",
            end: "2027-03-28T03:00:00",
          },
        ],
        fromZone: "Europe/London",
        toZone: "America/New_York",
      }),
    ).toEqual([
      {
        type: "timeSlot",
        start: "2027-03-27T20:30:00",
        end: "2027-03-27T23:00:00",
      },
    ]);
  });

  it("leaves date options alone", () => {
    expect(
      convertWallTimes({
        options: [{ type: "date", date: "2027-03-01" }],
        fromZone: "Europe/London",
        toZone: "Pacific/Auckland",
      }),
    ).toEqual([{ type: "date", date: "2027-03-01" }]);
  });
});

describe("getEventTimeZone", () => {
  it("returns null for a floating poll", () => {
    expect(
      getEventTimeZone({
        floating: true,
        displayTimeZone: null,
        timeZone: null,
        ownerTimeZone: "Asia/Tokyo",
      }),
    ).toBeNull();
  });

  it("returns the pinned zone over the entry and owner zones", () => {
    expect(
      getEventTimeZone({
        floating: false,
        displayTimeZone: "Europe/London",
        timeZone: "America/New_York",
        ownerTimeZone: "Asia/Tokyo",
      }),
    ).toBe("Europe/London");
  });

  it("returns the owner's zone when the poll is not pinned", () => {
    expect(
      getEventTimeZone({
        floating: false,
        displayTimeZone: null,
        timeZone: null,
        ownerTimeZone: "Asia/Tokyo",
      }),
    ).toBe("Asia/Tokyo");
  });

  it("returns UTC when the poll is not pinned and the owner has no zone", () => {
    expect(
      getEventTimeZone({
        floating: false,
        displayTimeZone: null,
        timeZone: null,
        ownerTimeZone: null,
      }),
    ).toBe("UTC");
  });

  it("returns the entry zone when the poll is not pinned", () => {
    expect(
      getEventTimeZone({
        floating: false,
        displayTimeZone: null,
        timeZone: "America/St_Johns",
        ownerTimeZone: "Asia/Kathmandu",
      }),
    ).toBe("America/St_Johns");
  });

  it("treats an empty entry zone as absent", () => {
    expect(
      getEventTimeZone({
        floating: false,
        displayTimeZone: null,
        timeZone: "",
        ownerTimeZone: "Asia/Kathmandu",
      }),
    ).toBe("Asia/Kathmandu");
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases the address", () => {
    expect(normalizeEmail(" Jo@Example.COM ")).toBe("jo@example.com");
  });
});

describe("getManagedPollIdFromPath", () => {
  it.each([
    ["/polls/abc123", "abc123"],
    ["/polls/abc123/results", null],
    ["/polls", null],
    ["/poll/abc123", null],
    ["https://evil.com/polls/abc123", null],
    ["//evil.com/polls/abc123", null],
    [["/polls/a", "/polls/b"], null],
    [undefined, null],
  ])("%j -> %j", (path, expected) => {
    expect(getManagedPollIdFromPath(path)).toBe(expected);
  });
});
