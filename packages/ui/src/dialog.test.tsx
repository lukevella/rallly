import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogPending,
  DialogTitle,
} from "./dialog";

afterEach(cleanup);

function renderDialog(pending: boolean) {
  const onOpenChange = vi.fn();
  const dialog = (pending: boolean, open = true) => (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Rename</DialogTitle>
        <DialogPending when={pending} />
        <DialogClose render={<Button />}>Cancel</DialogClose>
      </DialogContent>
    </Dialog>
  );
  const { rerender } = render(dialog(pending));
  return {
    onOpenChange,
    update: (pending: boolean, open?: boolean) =>
      rerender(dialog(pending, open)),
  };
}

const waysToClose = {
  Escape: () => userEvent.keyboard("{Escape}"),
  "the X button": () =>
    userEvent.click(screen.getByRole("button", { name: "Close" })),
  "a close button": () =>
    userEvent.click(screen.getByRole("button", { name: "Cancel" })),
  "a press outside": async () => {
    const viewport = document.querySelector('[data-slot="dialog-viewport"]');
    if (!viewport) throw new Error("The dialog has no viewport");
    await userEvent.click(viewport);
  },
};

describe("DialogPending", () => {
  it.each(
    Object.entries(waysToClose),
  )("refuses %s until the form settles", async (_, close) => {
    const { onOpenChange, update } = renderDialog(true);

    await close();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Rename" })).toBeTruthy();

    update(false);
    await close();
    expect(onOpenChange).toHaveBeenCalledOnce();
    expect(onOpenChange.mock.calls[0][0]).toBe(false);
  });

  it("lets the form close the dialog itself", async () => {
    const { update } = renderDialog(true);

    update(true, false);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    update(false, true);
    expect(screen.getByRole("dialog", { name: "Rename" })).toBeTruthy();
  });
});
