import { afterEach, describe, expect, it, vi } from "vitest";
import { EditPoll } from "@/features/poll/components/edit-poll";
import type { PollDetails } from "@/features/poll/types";
import { render, screen } from "@/test/test-utils";

const { usePoll } = vi.hoisted(() => ({ usePoll: vi.fn() }));

vi.mock("@/features/poll/client", () => ({
  usePoll,
  useParticipants: () => ({ participants: [] }),
}));

vi.mock("@/features/user/client", () => ({
  useUser: () => ({ user: undefined }),
}));

vi.mock("@/features/poll/components/use-poll-actions", () => ({
  useUpdatePollMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/components/modal/modal-provider", () => ({
  useModalContext: () => ({ render: vi.fn() }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

// The event details and settings cards play no part in these tests.
vi.mock("@/features/poll/components/forms/poll-details-form", () => ({
  PollDetailsForm: () => null,
}));
vi.mock("@/features/poll/components/forms/poll-settings", () => ({
  PollSettingsForm: () => null,
}));

// jsdom has no ResizeObserver, which the view tabs use.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const pollWithDates = (...days: string[]) =>
  ({
    id: "poll-1",
    title: "Team lunch",
    location: null,
    description: null,
    conferencing: null,
    timeZone: null,
    displayTimeZone: null,
    floating: true,
    options: days.map((day) => ({
      id: day,
      startTime: new Date(`${day}T00:00:00Z`),
      duration: 0,
    })),
  }) as Partial<PollDetails> as PollDetails;

describe("EditPoll calendar", () => {
  const originalTimeZone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = originalTimeZone;
  });

  // One zone only: lib/datetime/format caches its formatters, so a second zone
  // in this file would get its month label in the first one.
  it("opens on the month of the first option west of UTC", () => {
    process.env.TZ = "America/New_York";
    usePoll.mockReturnValue(pollWithDates("2027-01-01", "2027-01-02"));

    render(<EditPoll conferencing={null} returnHref="/" />);

    expect(screen.getByText("January 2027")).toBeInTheDocument();
  });
});
