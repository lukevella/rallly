import { useDialog } from "@rallly/ui/dialog";
import { act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { reopenPollAction } from "@/features/poll/actions";
import { render, screen, waitFor } from "@/test/test-utils";
import { ReopenScheduledPollDialog } from "./reopen-scheduled-poll-dialog";

vi.mock("@/features/poll/actions", () => ({ reopenPollAction: vi.fn() }));

function Page() {
  const dialog = useDialog();
  return (
    <>
      <button type="button" {...dialog.triggerProps}>
        Open
      </button>
      <ReopenScheduledPollDialog pollId="poll-1" {...dialog.dialogProps} />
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
