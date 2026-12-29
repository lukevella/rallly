import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@/test/test-utils";
import { ConfirmBillingChangeDialog } from "./confirm-billing-change-dialog";

const { preview, apply, success } = vi.hoisted(() => ({
  preview: vi.fn(),
  apply: vi.fn(),
  success: vi.fn(),
}));
const translations = vi.hoisted(() => ({ areReplaced: false }));

vi.mock("@/features/billing/actions", () => ({
  previewBillingChangeAction: preview,
  applyBillingChangeAction: apply,
}));
// Each action is its own `executeOrThrow`, stable across renders like the hook,
// until a page refresh replaces the translations its error toast uses
vi.mock("@/lib/safe-action/client", () => ({
  useSafeAction: (action: (input: unknown) => unknown) => ({
    executeOrThrow: translations.areReplaced
      ? (input: unknown) => action(input)
      : action,
  }),
}));
vi.mock("@/lib/datetime/client", () => ({
  useDateTimeConfig: () => ({ locale: "en" }),
}));
vi.mock("@rallly/ui/sonner", () => ({ toast: { success } }));
vi.mock("@/components/refresh-on-focus", () => ({
  RefreshOnFocus: () => null,
}));

const quote = (overrides: object = {}) => ({
  ok: true,
  revision: "r1",
  amountDue: 1234,
  currency: "usd",
  prorationDate: 1000,
  priceIds: ["pro_y"],
  pendingPayment: null,
  endingApiPollLimit: null,
  ...overrides,
});

const onOpenChange = vi.fn();

function dialog({
  revision = "r1",
  seatDelta = 2,
}: {
  revision?: string;
  seatDelta?: number;
} = {}) {
  return (
    <ConfirmBillingChangeDialog
      open
      onOpenChange={onOpenChange}
      change={{ type: "seats", seatDelta }}
      revision={revision}
      successMessage="Seats updated"
    >
      What changes
    </ConfirmBillingChangeDialog>
  );
}

const pay = () => screen.findByRole("button", { name: "Confirm and pay" });

describe("ConfirmBillingChangeDialog", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    translations.areReplaced = false;
  });

  it("applies the previewed revision and closes", async () => {
    preview.mockResolvedValue(quote());
    apply.mockResolvedValue({ ok: true });
    render(dialog());

    const button = await pay();
    expect(screen.getByText("$12.34")).toBeInTheDocument();
    fireEvent.click(button);

    await waitFor(() => expect(success).toHaveBeenCalledWith("Seats updated"));
    expect(apply).toHaveBeenCalledExactlyOnceWith({
      revision: "r1",
      change: { type: "seats", seatDelta: 2 },
      prorationDate: 1000,
      priceIds: ["pro_y"],
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("does not preview again when the paid change refreshes the page", async () => {
    preview.mockResolvedValue(quote());
    const answer = Promise.withResolvers<{ ok: true }>();
    apply.mockReturnValue(answer.promise);
    const { rerender } = render(dialog());
    fireEvent.click(await pay());

    rerender(dialog({ revision: "r2", seatDelta: 0 }));
    answer.resolve({ ok: true });

    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it("asks to confirm a new preview after a conflict", async () => {
    preview.mockResolvedValueOnce(quote());
    apply.mockResolvedValueOnce({ ok: false, reason: "conflict" });
    preview.mockResolvedValue(quote({ revision: "r2", amountDue: 9900 }));
    const { rerender } = render(dialog());
    fireEvent.click(await pay());
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
    rerender(dialog({ revision: "r2", seatDelta: 1 }));

    expect(await screen.findByText("$99")).toBeInTheDocument();
    expect(
      screen.getByText(/your subscription has changed/i),
    ).toBeInTheDocument();
    expect(apply).toHaveBeenCalledTimes(1);

    apply.mockResolvedValue({ ok: true });
    fireEvent.click(await pay());
    await waitFor(() =>
      expect(apply).toHaveBeenLastCalledWith({
        revision: "r2",
        change: { type: "seats", seatDelta: 1 },
        prorationDate: 1000,
        priceIds: ["pro_y"],
      }),
    );
  });

  it("previews again when the page was out of date on opening", async () => {
    preview.mockResolvedValueOnce({ ok: false, reason: "conflict" });
    preview.mockResolvedValue(quote({ revision: "r2" }));
    const { rerender } = render(dialog());
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
    rerender(dialog({ revision: "r2", seatDelta: 1 }));

    expect(await pay()).toBeEnabled();
    expect(preview).toHaveBeenLastCalledWith({
      revision: "r2",
      change: { type: "seats", seatDelta: 1 },
    });
  });

  it("links to the invoice when the card is declined", async () => {
    preview.mockResolvedValue(quote());
    apply.mockResolvedValue({
      ok: false,
      reason: "payment_failed",
      paymentUrl: "https://pay.test",
    });
    render(dialog());
    fireEvent.click(await pay());

    expect(
      await screen.findByRole("link", { name: "Complete payment" }),
    ).toHaveAttribute("href", "https://pay.test");
    expect(success).not.toHaveBeenCalled();
  });

  it("closes the failure once the subscription changes", async () => {
    preview.mockResolvedValue(quote());
    apply.mockResolvedValue({
      ok: false,
      reason: "payment_failed",
      paymentUrl: "https://pay.test",
    });
    const { rerender } = render(dialog());
    fireEvent.click(await pay());
    await screen.findByRole("link", { name: "Complete payment" });

    // Back in the tab without having paid
    translations.areReplaced = true;
    rerender(dialog());
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Complete payment" }),
    ).toBeInTheDocument();

    rerender(dialog({ revision: "r2", seatDelta: 0 }));

    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it("asks to confirm a new amount when the preview expired", async () => {
    preview.mockResolvedValueOnce(quote());
    preview.mockResolvedValue(quote({ amountDue: 1200, prorationDate: 5000 }));
    apply.mockResolvedValueOnce({ ok: false, reason: "preview_expired" });
    render(dialog());
    fireEvent.click(await pay());

    expect(await screen.findByText("$12")).toBeInTheDocument();
    expect(screen.getByText(/amount due was out of date/i)).toBeInTheDocument();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("warns about an unpaid change and an ending limit before confirming", async () => {
    preview.mockResolvedValue(
      quote({
        pendingPayment: { paymentUrl: "https://pay.test/earlier" },
        endingApiPollLimit: 1000,
      }),
    );
    render(dialog());

    expect(
      await screen.findByText(/an earlier change is not paid/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Complete payment" }),
    ).toHaveAttribute("href", "https://pay.test/earlier");
    expect(
      screen.getByText(/your higher api limit ends now/i),
    ).toBeInTheDocument();
  });

  it("offers to load the preview again when it fails", async () => {
    preview.mockRejectedValueOnce(new Error("network"));
    preview.mockResolvedValue(quote());
    render(dialog());

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await pay()).toBeEnabled();
  });
});
