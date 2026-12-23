import { useDialog } from "@rallly/ui/dialog";
import { Toaster } from "@rallly/ui/sonner";
import { act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { reopenPollAction } from "@/features/poll/actions";
import { render, screen, waitFor } from "@/test/test-utils";
import { ReopenScheduledPollDialog } from "./reopen-scheduled-poll-dialog";

vi.mock("@/features/poll/actions", () => ({ reopenPollAction: vi.fn() }));

// Sonner reads the color scheme, which jsdom has no answer for.
vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
}));

function Page() {
  const dialog = useDialog();
  return (
    <>
      <button type="button" {...dialog.triggerProps}>
        Open
      </button>
      <ReopenScheduledPollDialog
        pollId="poll-1"
        eventId="event-1"
        {...dialog.dialogProps}
      />
    </>
  );
}

it("closes a confirmation opened again while the poll was reopening", async () => {
  let settle: (result: object) => void = () => {};
  vi.mocked(reopenPollAction).mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve as typeof settle;
      }),
  );
  render(<Page />);
  const open = () =>
    userEvent.click(screen.getByRole("button", { name: "Open" }));
  const expectClosed = () =>
    waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );

  await open();
  await userEvent.click(screen.getByRole("button", { name: "Reopen poll" }));
  await expectClosed();

  await open();
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  await act(async () => settle({ data: { ok: true } }));
  await expectClosed();
});

it("reports a poll that changed and does not say it reopened", async () => {
  vi.mocked(reopenPollAction).mockResolvedValue({
    data: { ok: false, error: { code: "SCHEDULED_EVENT_CHANGED" } },
  } as never);
  render(
    <>
      <Page />
      <Toaster />
    </>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  await userEvent.click(screen.getByRole("button", { name: "Reopen poll" }));

  expect(
    await screen.findByText(/This poll was changed since you opened it/),
  ).toBeInTheDocument();
  expect(screen.queryByText("Poll reopened")).not.toBeInTheDocument();
  expect(reopenPollAction).toHaveBeenCalledWith(
    expect.objectContaining({ eventId: "event-1" }),
  );
});
