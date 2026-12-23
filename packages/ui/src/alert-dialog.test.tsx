import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";
import { Button } from "./button";

afterEach(cleanup);

async function openDialog() {
  const onConfirm = vi.fn();
  render(
    <AlertDialog>
      <AlertDialogTrigger>Open</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>Delete poll?</AlertDialogTitle>
        <AlertDialogClose render={<Button />}>Cancel</AlertDialogClose>
        <AlertDialogClose render={<Button />} onClick={onConfirm}>
          Delete
        </AlertDialogClose>
      </AlertDialogContent>
    </AlertDialog>,
  );
  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  await screen.findByRole("alertdialog", { name: "Delete poll?" });
  return { onConfirm };
}

const expectClosed = () =>
  waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

describe("AlertDialog", () => {
  it("starts on Cancel and closes at once when confirmed", async () => {
    const { onConfirm } = await openDialog();
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Cancel"),
    );

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    await expectClosed();
  });

  it("closes on Escape without confirming", async () => {
    const { onConfirm } = await openDialog();
    await userEvent.keyboard("{Escape}");
    await expectClosed();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("stays open on a press outside", async () => {
    await openDialog();
    const backdrop = document.querySelector(
      '[data-slot="alert-dialog-backdrop"]',
    );
    if (!backdrop) throw new Error("The dialog has no backdrop");
    await userEvent.click(backdrop);
    await userEvent.click(document.body);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });
});
