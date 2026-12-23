import { useDialog } from "@rallly/ui/dialog";
import { Toaster } from "@rallly/ui/sonner";
import { act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { closePollAction } from "@/features/poll/actions";
import { render, screen, waitFor } from "@/test/test-utils";
import { ClosePollDialog } from "./close-poll-dialog";

vi.mock("@/features/poll/actions", () => ({ closePollAction: vi.fn() }));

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
      <ClosePollDialog pollId="poll-1" {...dialog.dialogProps} />
      <Toaster />
    </>
  );
}

async function confirm() {
  let settle: (result: object) => void = () => {};
  vi.mocked(closePollAction).mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve as typeof settle;
      }),
  );
  render(<Page />);
  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  await userEvent.click(screen.getByRole("button", { name: "Close poll" }));
  return (result: object) => act(async () => settle(result));
}

describe("ClosePollDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("closes at once and reports progress in a toast", async () => {
    const settle = await confirm();

    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(await screen.findByText("Loading...")).toBeInTheDocument();

    await settle({ data: undefined });
    expect(await screen.findByText("Poll closed")).toBeInTheDocument();
    expect(closePollAction).toHaveBeenCalledOnce();
  });

  it("can't be confirmed again while the action runs", async () => {
    const settle = await confirm();
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );

    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    const button = screen.getByRole("button", { name: "Close poll" });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(closePollAction).toHaveBeenCalledOnce();

    await settle({ data: undefined });
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("shows a failure once", async () => {
    const settle = await confirm();
    await screen.findByText("Loading...");

    await settle({ serverError: "INTERNAL_SERVER_ERROR" });

    await waitFor(() =>
      expect(screen.queryByText("Loading...")).not.toBeInTheDocument(),
    );
    expect(document.querySelectorAll('[data-type="error"]')).toHaveLength(1);
    expect(screen.queryByText("Poll closed")).not.toBeInTheDocument();
  });
});
