import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@/test/test-utils";
import { ApiPollTierDialog } from "./api-poll-tier-dialog";

const { preview, apply, success } = vi.hoisted(() => ({
  preview: vi.fn(),
  apply: vi.fn(),
  success: vi.fn(),
}));

vi.mock("@/features/billing/actions", () => ({
  previewBillingChangeAction: preview,
  applyBillingChangeAction: apply,
}));
vi.mock("@/lib/safe-action/client", () => ({
  useSafeAction: (action: unknown) => ({ executeOrThrow: action }),
}));
vi.mock("@/lib/datetime/client", () => ({
  useDateTimeConfig: () => ({ locale: "en", timeZone: "UTC" }),
}));
vi.mock("@/components/refresh-on-focus", () => ({
  RefreshOnFocus: () => null,
}));
vi.mock("@rallly/posthog/client", () => ({ posthog: { capture: vi.fn() } }));
vi.mock("@rallly/ui/sonner", () => ({ toast: { success } }));

type Form = NonNullable<React.ComponentProps<typeof ApiPollTierDialog>["form"]>;

const baseForm: Form = {
  currentTier: null,
  prices: {
    currency: "usd",
    interval: "month",
    amounts: { small: 3000, medium: 5000, large: 9000, xlarge: 20000 },
  },
  keptOnDowngrade: null,
  revision: "r1",
};

const largeForm: Form = {
  ...baseForm,
  currentTier: "large",
  keptOnDowngrade: { limit: 1000, until: new Date("2027-01-20T00:00:00Z") },
};

function dialog(form: Form) {
  return (
    <ApiPollTierDialog
      hasAddon={form.currentTier !== null}
      form={form}
      revision={form.revision}
    />
  );
}

async function open(form: Form) {
  const view = render(dialog(form));
  fireEvent.click(
    await screen.findByRole("button", {
      name: form.currentTier ? "Change tier" : "Upgrade",
    }),
  );
  await screen.findByRole("dialog", { name: "Choose an API poll tier" });
  return view;
}

const option = (polls: string) =>
  screen.getByRole("radio", { name: `${polls} polls per month` });
const pay = () => screen.findByRole("button", { name: "Confirm and pay" });

const amounts = { small: 1500, medium: 2500, large: 4500, xlarge: 10000 };

describe("ApiPollTierDialog", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    preview.mockImplementation(
      ({
        revision,
        change,
      }: {
        revision: string;
        change: { tier: keyof typeof amounts | null };
      }) =>
        Promise.resolve({
          ok: true,
          revision,
          amountDue: change.tier ? amounts[change.tier] : 0,
          currency: "usd",
          prorationDate: 1000,
          priceIds: ["price"],
          pendingPayment: null,
          endingApiPollLimit: null,
        }),
    );
  });

  it("lists each tier with its price and the amount due for the next one up", async () => {
    await open(baseForm);

    expect(option("50")).toHaveAccessibleDescription("Included with Pro");
    expect(option("250")).toHaveAccessibleDescription("$30 /month");
    expect(option("500")).toHaveAccessibleDescription("$50 /month");
    expect(option("1,000")).toHaveAccessibleDescription("$90 /month");
    expect(option("2,500")).toHaveAccessibleDescription("$200 /month");
    expect(option("250")).toBeChecked();
    expect(screen.getByText("Due today")).toBeInTheDocument();
    expect(await screen.findByText("$15")).toBeInTheDocument();
  });

  it("shows yearly prices in the subscription's currency", async () => {
    await open({
      ...baseForm,
      prices: {
        currency: "eur",
        interval: "year",
        amounts: { small: 27000, medium: 45000, large: 80000, xlarge: 180000 },
      },
    });

    expect(option("250")).toHaveAccessibleDescription("€270 /year");
  });

  it("updates the amount due when another tier is picked and applies it", async () => {
    apply.mockResolvedValue({ ok: true });
    await open(baseForm);

    fireEvent.click(option("1,000"));
    expect(await screen.findByText("$45")).toBeInTheDocument();
    fireEvent.click(await pay());

    await waitFor(() =>
      expect(success).toHaveBeenCalledWith("API poll tier changed"),
    );
    expect(apply).toHaveBeenCalledExactlyOnceWith({
      revision: "r1",
      change: { type: "api_tier", tier: "large" },
      prorationDate: 1000,
      priceIds: ["price"],
    });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("ignores an amount that arrives after another tier was picked", async () => {
    const late = Promise.withResolvers<unknown>();
    preview.mockReturnValueOnce(late.promise);
    await open(baseForm);

    fireEvent.click(option("1,000"));
    await screen.findByText("$45");
    late.resolve({
      ok: true,
      revision: "r1",
      amountDue: 1500,
      currency: "usd",
      prorationDate: 1000,
      priceIds: [],
      pendingPayment: null,
      endingApiPollLimit: null,
    });
    await late.promise;

    expect(screen.getByText("$45")).toBeInTheDocument();
    expect(screen.queryByText("$15")).not.toBeInTheDocument();
  });

  it("removes the add-on with no charge when Included is picked", async () => {
    await open(largeForm);

    fireEvent.click(option("50"));

    expect(await screen.findByText("$0")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "You keep 1,000 API polls per month until January 20, 2027. After that, your tier has 50.",
    );
    expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled();
    expect(preview).toHaveBeenLastCalledWith({
      revision: "r1",
      change: { type: "api_tier", tier: null },
    });
  });

  it("has nothing to confirm for the current tier", async () => {
    await open(largeForm);

    fireEvent.click(option("1,000"));

    expect(screen.queryByText("Due today")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
  });

  it("locks the tiers and keeps the confirmation while a change applies", async () => {
    const answer = Promise.withResolvers<{ ok: true }>();
    apply.mockReturnValue(answer.promise);
    const { rerender } = await open(baseForm);
    fireEvent.click(await pay());

    await waitFor(() =>
      expect(option("500")).toHaveAttribute("aria-disabled", "true"),
    );
    // The refreshed page arrives before the answer
    rerender(dialog({ ...baseForm, currentTier: "small", revision: "r2" }));
    expect(screen.getByText("Due today")).toBeInTheDocument();
    answer.resolve({ ok: true });

    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it("closes a declined payment once the change is paid", async () => {
    apply.mockResolvedValue({
      ok: false,
      reason: "payment_failed",
      paymentUrl: "https://pay.test",
    });
    const { rerender } = await open(baseForm);
    fireEvent.click(await pay());
    expect(
      await screen.findByRole("link", { name: "Complete payment" }),
    ).toHaveAttribute("href", "https://pay.test");

    rerender(dialog({ ...baseForm, currentTier: "small", revision: "r2" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("keeps the payment link when a refresh cannot load the prices", async () => {
    apply.mockResolvedValue({
      ok: false,
      reason: "payment_failed",
      paymentUrl: "https://pay.test",
    });
    const { rerender } = await open(baseForm);
    fireEvent.click(await pay());
    await screen.findByRole("link", { name: "Complete payment" });

    rerender(<ApiPollTierDialog hasAddon={false} form={null} revision="r1" />);
    expect(
      screen.getByRole("link", { name: "Complete payment" }),
    ).toHaveAttribute("href", "https://pay.test");

    // The invoice was paid, and the prices still do not load
    rerender(<ApiPollTierDialog hasAddon form={null} revision="r2" />);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    // Closed, not only hidden until the prices load
    rerender(dialog({ ...baseForm, currentTier: "small", revision: "r2" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change tier" })).toBeEnabled();
  });

  it("disables a tier with no price in the currency and says why", async () => {
    await open({
      ...baseForm,
      prices: {
        currency: "sek",
        interval: "month",
        amounts: { small: null, medium: 50000, large: null, xlarge: null },
      },
    });

    expect(option("250")).toHaveAttribute("aria-disabled", "true");
    expect(option("250")).toHaveAccessibleDescription("Not available in SEK");
    expect(option("500")).toBeChecked();
  });

  it("links to support for more than the highest tier", async () => {
    await open({ ...largeForm, currentTier: "xlarge" });

    expect(option("2,500")).toBeChecked();
    expect(screen.getByRole("link", { name: "Contact us" })).toHaveAttribute(
      "href",
      "mailto:support@rallly.co",
    );
  });

  it("cannot open when the subscription cannot change", async () => {
    render(<ApiPollTierDialog hasAddon={false} form={null} revision="r1" />);

    expect(
      await screen.findByRole("button", { name: "Upgrade" }),
    ).toBeDisabled();
  });
});
