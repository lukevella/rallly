import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WaitlistControls } from "./waitlist-controls";

const { action, refresh } = vi.hoisted(() => ({
  action: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/features/poll/participant/actions", () => ({
  changeWaitlistAction: action,
}));
vi.mock("@/features/poll/invite/client", () => ({
  runBallotAction: async (run: () => Promise<{ data: unknown }>) =>
    (await run()).data,
  useBallotErrorMessage: () => (reason: string) => reason,
}));
vi.mock("@/i18n/client", () => ({
  useTranslation: () => ({
    t: (_key: string, values: { defaultValue: string }) => values.defaultValue,
  }),
  Trans: ({ defaults }: { defaults: string }) => defaults,
}));

const option = { id: "slot", label: "Monday", full: true, confirmed: false };
const props = {
  participantId: "bob",
  options: [option],
  waitingOptionIds: [],
  canRespond: true,
  deadline: null,
};

describe("waitlist controls", () => {
  beforeEach(() => {
    action.mockReset();
    refresh.mockReset();
  });
  it("joins explicitly and refreshes the poll", async () => {
    action.mockResolvedValue({ data: { ok: true } });
    render(<WaitlistControls {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Join waitlist" }));
    await waitFor(() =>
      expect(action).toHaveBeenCalledWith({
        participantId: "bob",
        optionId: "slot",
        token: undefined,
        join: true,
      }),
    );
    expect(refresh).toHaveBeenCalled();
  });
  it("shows waiting and allows leaving", async () => {
    action.mockResolvedValue({ data: { ok: true } });
    render(<WaitlistControls {...props} waitingOptionIds={["slot"]} />);
    expect(screen.getByText("Waiting")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Leave waitlist" }));
    await waitFor(() =>
      expect(action).toHaveBeenCalledWith(
        expect.objectContaining({ join: false }),
      ),
    );
  });
  it("does not offer joining after expiry and asks new visitors to save a response", () => {
    const { rerender } = render(
      <WaitlistControls {...props} deadline={new Date(0)} />,
    );
    expect(
      screen.queryByRole("button", { name: "Join waitlist" }),
    ).not.toBeInTheDocument();
    rerender(<WaitlistControls {...props} participantId={undefined} />);
    expect(screen.getByText(/first save a response/)).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
  });
  it("shows a concurrent change error and refreshes", async () => {
    action.mockResolvedValue({ data: { ok: false, reason: "optionNotFull" } });
    render(<WaitlistControls {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Join waitlist" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("optionNotFull");
    expect(refresh).toHaveBeenCalled();
  });
});
