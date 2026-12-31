import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PollEvent } from "@/features/scheduled-event/types";
import { DateTimeProvider } from "@/lib/datetime/client";
import { render, screen, within } from "@/test/test-utils";
import { PollEvents } from "./poll-events";

const poll = vi.hoisted(() => ({
  id: "poll-1",
  spaceId: "space-1",
  userId: "user-1" as string | null,
  status: "open",
  floating: false,
  options: [] as object[],
}));
vi.mock("@/features/poll/client", () => ({
  usePoll: () => poll,
  PollTimesScope: ({ children }: { children: React.ReactNode }) => children,
}));

const can = vi.hoisted(() => vi.fn());
vi.mock("@/features/space/client", () => ({
  useSpace: () => ({
    data: { id: "space-1", sendsParticipantEmails: true },
    getMemberAbility: () => ({ can }),
  }),
}));
vi.mock("../../../actions", () => ({ cancelScheduledEventAction: vi.fn() }));
vi.mock("./poll-results", () => ({
  AvailabilityBar: () => null,
  BestMarker: () => null,
}));
vi.mock("./finalize-dialog", () => ({ FinalizeDialog: () => null }));

const option = (id: string, day: number) => ({
  id,
  startTime: new Date(Date.UTC(2099, 0, day, 10)),
  duration: 60,
});
const options = [
  option("a", 14),
  option("b", 15),
  option("c", 16),
  option("d", 17),
];
const participant = (id: string, optionIds: string[]) => ({
  id,
  name: id,
  image: null,
  votes: optionIds.map((optionId) => ({ optionId, type: "yes" as const })),
});
const participants = [
  participant("p1", ["a", "b", "c", "d"]),
  participant("p2", ["a", "b", "c"]),
  participant("p3", ["a", "b"]),
  participant("p4", ["a"]),
];

const event = (overrides: Partial<PollEvent> = {}): PollEvent => ({
  id: "event-1",
  title: "Team offsite",
  start: new Date(Date.UTC(2099, 0, 14, 10)),
  end: new Date(Date.UTC(2099, 0, 14, 11)),
  allDay: false,
  timeZone: "UTC",
  userId: "user-1",
  phase: "upcoming",
  isThisYear: true,
  ...overrides,
});

function renderEvents(
  props: Partial<React.ComponentProps<typeof PollEvents>> = {},
) {
  render(
    <DateTimeProvider locale="en" timeZone="UTC">
      <PollEvents
        events={[]}
        upcomingOptions={options}
        participants={participants}
        calendar={{} as React.ComponentProps<typeof PollEvents>["calendar"]}
        {...props}
      />
    </DateTimeProvider>,
  );
  return within(screen.getByRole("region", { name: /^Events/ }));
}

const pickButtons = () =>
  screen.queryAllByRole("button", { name: "Pick this date" });

beforeEach(() => {
  Object.assign(poll, { status: "open", userId: "user-1", options });
  can.mockReturnValue(true);
});

describe("without an event", () => {
  it("suggests the three most popular dates", () => {
    const section = renderEvents();
    expect(section.getByText("Suggested dates")).toBeInTheDocument();
    expect(
      pickButtons().map((button) => button.getAttribute("aria-describedby")),
    ).toEqual(["suggested-date-a", "suggested-date-b", "suggested-date-c"]);
    expect(section.getByText("See all results")).toBeInTheDocument();
  });

  it("leaves out dates that have passed", () => {
    const section = renderEvents({ upcomingOptions: options.slice(1) });
    expect(section.queryByText("Wednesday, January 14")).toBeNull();
    expect(pickButtons()).toHaveLength(3);
  });

  it("disables picking while the poll is unassigned", () => {
    poll.userId = null;
    renderEvents();
    expect(pickButtons()).toHaveLength(3);
    for (const button of pickButtons()) {
      expect(button).toBeDisabled();
    }
  });

  it("says when suggestions will appear", () => {
    const section = renderEvents({ participants: [] });
    expect(
      section.getByText("Suggested dates will appear here when people respond"),
    ).toBeInTheDocument();
    expect(section.queryByText("See all results")).toBeNull();
  });

  it("says when every date has passed", () => {
    expect(
      renderEvents({ upcomingOptions: [] }).getByText(
        "Every date in this poll has passed",
      ),
    ).toBeInTheDocument();
  });
});

describe("with an event", () => {
  it("shows the event in place of the suggestions", () => {
    poll.status = "scheduled";
    const section = renderEvents({ events: [event()] });
    expect(section.getByText("Team offsite")).toBeInTheDocument();
    expect(
      section.getByRole("button", { name: "Add to calendar" }),
    ).toBeInTheDocument();
    expect(section.queryByText("Suggested dates")).toBeNull();
  });

  it("offers nothing on an event that is over", () => {
    poll.status = "scheduled";
    const section = renderEvents({ events: [event({ phase: "past" })] });
    expect(section.getByText("Ended")).toBeInTheDocument();
    expect(section.queryByRole("button")).toBeNull();
  });

  it("doesn't suggest dates while the poll can't be booked again", () => {
    poll.status = "scheduled";
    const section = renderEvents({ events: [event({ phase: "canceled" })] });
    expect(section.getByText("Canceled")).toBeInTheDocument();
    expect(pickButtons()).toHaveLength(0);
  });

  it("suggests dates again above the canceled event once reopened", () => {
    const section = renderEvents({ events: [event({ phase: "canceled" })] });
    const suggestions = section.getByText("Suggested dates");
    expect(
      suggestions.compareDocumentPosition(section.getByText("Team offsite")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("counts the events once there are several", () => {
    poll.status = "scheduled";
    renderEvents({ events: [event(), event({ id: "event-2" })] });
    expect(
      screen.getByRole("region", { name: "Events 2" }),
    ).toBeInTheDocument();
  });
});
