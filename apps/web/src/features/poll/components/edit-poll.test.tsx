import userEvent from "@testing-library/user-event";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import ModalProvider from "@/components/modal/modal-provider";
import { render, screen, within } from "@/test/test-utils";
import { EditPoll } from "./edit-poll";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/features/user/client", () => ({
  useUser: () => ({ user: undefined }),
}));
vi.mock("@/features/billing/client", () => ({ useIsFree: () => false }));
vi.mock("@rallly/posthog/client", () => ({ posthog: { capture: vi.fn() } }));

const days = ["24", "25", "26", "27"];
const mutate = vi.fn();
vi.mock("@/features/poll/components/use-poll-actions", () => ({
  useUpdatePollMutation: () => ({ mutate }),
}));

vi.mock("@/features/poll/client", () => ({
  usePoll: () => ({
    id: "poll",
    title: "Meetup",
    timeZone: "UTC",
    displayTimeZone: "UTC",
    allowTentativeVotes: true,
    options: days.map((day) => ({
      id: day,
      startTime: new Date(`2030-12-${day}T09:00:00Z`),
      duration: 60,
    })),
  }),
  useParticipants: () => ({
    participants: [
      {
        votes: [
          { optionId: "24", type: "yes" },
          { optionId: "25", type: "ifNeedBe" },
          { optionId: "26", type: "no" },
        ],
      },
    ],
  }),
}));

// jsdom does not implement the layout observer used by the calendar tabs.
beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterAll(() => {
  vi.unstubAllGlobals();
});

async function removeDate(day: string) {
  const user = userEvent.setup();
  render(
    <ModalProvider>
      <EditPoll conferencing={null} returnHref="/poll" />
    </ModalProvider>,
  );
  await user.click(screen.getAllByLabelText("More options")[days.indexOf(day)]);
  await user.click(await screen.findByText("Delete date"));
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  return user;
}

function expectSaved(day: string) {
  expect(mutate).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ optionsToDelete: [day] }),
    expect.anything(),
  );
}

describe("EditPoll vote loss warning", () => {
  beforeEach(() => {
    mutate.mockClear();
  });

  it.each([
    ["If need be", "25"],
    ["Yes", "24"],
  ])("asks before deleting a date with %s votes", async (_, day) => {
    const user = await removeDate(day);
    expect(mutate).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: "Are you sure?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expectSaved(day);
  });

  it("keeps tentative votes when the organizer cancels", async () => {
    const user = await removeDate("25");
    expect(mutate).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mutate).not.toHaveBeenCalled();
  });

  it.each([
    ["a No vote", "26"],
    ["no votes", "27"],
  ])("saves immediately when the removed date has %s", async (_, day) => {
    await removeDate(day);
    expectSaved(day);
  });
});
