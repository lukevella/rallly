import { DialogTrigger, useDialog } from "@rallly/ui/dialog";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@/test/test-utils";
import { ManageSeatsDialog } from "./manage-seats-dialog";

vi.mock("@/features/billing/actions", () => ({ updateSeatsAction: vi.fn() }));

const execute = vi.fn();
vi.mock("@/lib/safe-action/client", () => ({
  useSafeAction: () => ({ execute, isPending: false }),
}));

vi.mock("@/features/billing/components/confirm-billing-change-dialog", () => ({
  ConfirmBillingChangeDialog: ({
    open,
    change,
    revision,
  }: {
    open?: boolean;
    change: unknown;
    revision: string;
  }) =>
    open ? (
      <div data-testid="confirm">{JSON.stringify([change, revision])}</div>
    ) : null,
}));

function Harness({
  inAppChanges,
}: {
  inAppChanges: { revision: string } | null;
}) {
  const dialog = useDialog();
  return (
    <ManageSeatsDialog
      {...dialog.dialogProps}
      currentSeats={2}
      usedSeats={1}
      inAppChanges={inAppChanges}
    >
      <DialogTrigger>Open</DialogTrigger>
    </ManageSeatsDialog>
  );
}

async function addTwoSeats() {
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  const increase = await screen.findByRole("button", {
    name: /increase seats/i,
  });
  fireEvent.click(increase);
  fireEvent.click(increase);
  fireEvent.click(screen.getByRole("button", { name: /^add/i }));
}

describe("ManageSeatsDialog", () => {
  beforeEach(() => {
    execute.mockClear();
  });

  it("opens the portal without the add-on", async () => {
    render(<Harness inAppChanges={null} />);
    await addTwoSeats();

    expect(execute).toHaveBeenCalledWith({ seatDelta: 2 });
    expect(screen.queryByTestId("confirm")).not.toBeInTheDocument();
  });

  it("confirms the change in the app with the add-on", async () => {
    render(<Harness inAppChanges={{ revision: "r1" }} />);
    await addTwoSeats();

    expect(screen.getByTestId("confirm")).toHaveTextContent(
      '[{"type":"seats","seatDelta":2},"r1"]',
    );
    expect(execute).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /increase seats/i }),
      ).not.toBeInTheDocument(),
    );
  });
});
