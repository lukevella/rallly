import { Form } from "@rallly/ui/form";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PollSettingsForm } from "@/features/poll/components/forms/poll-settings";
import type { PollSettingsFormData } from "@/features/poll/components/forms/types";
import { render, screen, within } from "@/test/test-utils";

vi.mock("@rallly/posthog/client", () => ({
  posthog: { capture: vi.fn() },
}));

const billing = vi.hoisted(() => ({ isFree: false, showPayWall: vi.fn() }));

vi.mock("@/features/billing/client", () => ({
  useIsFree: () => billing.isFree,
  showPayWall: billing.showPayWall,
}));

function TestForm({
  enableComments = false,
  allowTentativeVotes = true,
  hasTentativeVotes = false,
  requireParticipantEmail = false,
  resultsVisibility = "always",
  hideParticipants = false,
}: {
  enableComments?: boolean;
  allowTentativeVotes?: boolean;
  hasTentativeVotes?: boolean;
  requireParticipantEmail?: boolean;
  resultsVisibility?: PollSettingsFormData["resultsVisibility"];
  hideParticipants?: boolean;
}) {
  const form = useForm<PollSettingsFormData>({
    defaultValues: {
      enableComments,
      allowTentativeVotes,
      requireParticipantEmail,
      hideParticipants,
      resultsVisibility,
    },
  });
  return (
    <Form {...form}>
      <PollSettingsForm hasTentativeVotes={hasTentativeVotes} />
    </Form>
  );
}

describe("PollSettingsForm require email setting on a free space", () => {
  beforeEach(() => {
    billing.isFree = true;
    billing.showPayWall.mockClear();
  });

  afterEach(() => {
    billing.isFree = false;
  });

  it("switches on without the pay wall", async () => {
    const user = userEvent.setup();
    render(<TestForm />);
    const emailSwitch = screen.getByRole("switch", { name: /require email/i });
    await user.click(emailSwitch);
    expect(emailSwitch).toBeChecked();
    expect(billing.showPayWall).not.toHaveBeenCalled();
  });

  it("switches off without the pay wall", async () => {
    const user = userEvent.setup();
    render(<TestForm requireParticipantEmail={true} />);
    const emailSwitch = screen.getByRole("switch", { name: /require email/i });
    await user.click(emailSwitch);
    expect(emailSwitch).not.toBeChecked();
    expect(billing.showPayWall).not.toHaveBeenCalled();
  });

  it("marks the locked settings as Pro instead of the section", async () => {
    const user = userEvent.setup();
    render(<TestForm />);
    expect(screen.getByRole("group", { name: "Advanced" })).toBeInTheDocument();
    expect(
      screen.getByRole("switch", {
        name: "Hide participant list Unlock with Rallly Pro",
      }),
    ).toBeInTheDocument();

    const trigger = screen.getByRole("combobox", { name: "Show results" });
    expect(
      within(trigger).queryByRole("img", { name: "Unlock with Rallly Pro" }),
    ).not.toBeInTheDocument();
    await user.click(trigger);
    expect(
      (await screen.findAllByRole("option")).map((option) =>
        Boolean(
          within(option).queryByRole("img", { name: "Unlock with Rallly Pro" }),
        ),
      ),
    ).toEqual([false, true, true]);
  });

  it("keeps hide participant list behind the pay wall", async () => {
    const user = userEvent.setup();
    render(<TestForm />);
    await user.click(
      screen.getByRole("switch", { name: /hide participant list/i }),
    );
    expect(billing.showPayWall).toHaveBeenCalledWith(
      expect.objectContaining({ setting: "hideParticipants" }),
    );
  });
});

describe("PollSettingsForm show results setting", () => {
  afterEach(() => {
    billing.isFree = false;
  });

  it.each([
    /^After they respond/,
    /^Never/,
  ])("keeps %s behind the pay wall on a free space", async (name) => {
    billing.isFree = true;
    billing.showPayWall.mockClear();
    const user = userEvent.setup();
    render(<TestForm />);
    const trigger = screen.getByRole("combobox", { name: /show results/i });
    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name }));
    expect(billing.showPayWall).toHaveBeenCalledWith(
      expect.objectContaining({ setting: "resultsVisibility" }),
    );
    expect(trigger).toHaveTextContent("Always");
  });

  it("lets a free space go back to always", async () => {
    billing.isFree = true;
    billing.showPayWall.mockClear();
    const user = userEvent.setup();
    render(<TestForm resultsVisibility="never" />);
    const trigger = screen.getByRole("combobox", { name: /show results/i });
    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name: "Always" }));
    expect(trigger).toHaveTextContent("Always");
    expect(billing.showPayWall).not.toHaveBeenCalled();
  });

  it("offers to hide names only while results can be shown", async () => {
    const user = userEvent.setup();
    render(<TestForm enableComments={true} />);
    const trigger = screen.getByRole("combobox", { name: /show results/i });
    const queryNames = () =>
      screen.queryByRole("switch", { name: /hide participant list/i });
    expect(queryNames()).toBeInTheDocument();

    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name: "Never" }));
    expect(queryNames()).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: /comments/i }),
    ).not.toBeInTheDocument();

    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name: "Always" }));
    expect(queryNames()).not.toBeChecked();
    expect(screen.getByRole("switch", { name: /comments/i })).toBeChecked();
  });
});

describe("PollSettingsForm comments setting", () => {
  it("shows comments off by default", () => {
    render(<TestForm />);
    expect(screen.getByRole("switch", { name: /comments/i })).not.toBeChecked();
  });

  it("can be switched on", async () => {
    const user = userEvent.setup();
    render(<TestForm />);
    const commentsSwitch = screen.getByRole("switch", { name: /comments/i });
    await user.click(commentsSwitch);
    expect(commentsSwitch).toBeChecked();
  });

  it("is not offered while names are hidden", async () => {
    const user = userEvent.setup();
    render(<TestForm />);
    await user.click(
      screen.getByRole("switch", { name: /hide participant list/i }),
    );
    expect(
      screen.queryByRole("switch", { name: /comments/i }),
    ).not.toBeInTheDocument();
  });

  it("can be switched off on an older poll that also hides names", () => {
    render(<TestForm enableComments={true} hideParticipants={true} />);
    expect(screen.getByRole("switch", { name: /comments/i })).toBeChecked();
  });

  it("reflects polls that already have comments enabled", () => {
    render(<TestForm enableComments={true} />);
    expect(screen.getByRole("switch", { name: /comments/i })).toBeChecked();
  });
});

describe("PollSettingsForm response options setting", () => {
  it("offers all three answers by default", () => {
    render(<TestForm />);
    expect(
      screen.getByRole("combobox", { name: /response options/i }),
    ).toHaveTextContent(/if need be/i);
  });

  it("reflects polls that are already yes/no only", () => {
    render(<TestForm allowTentativeVotes={false} />);
    const trigger = screen.getByRole("combobox", { name: /response options/i });
    expect(trigger).toHaveTextContent(/yes/i);
    expect(trigger).not.toHaveTextContent(/if need be/i);
  });

  it("can be changed to a plain yes/no poll", async () => {
    const user = userEvent.setup();
    render(<TestForm />);
    const trigger = screen.getByRole("combobox", { name: /response options/i });
    await user.click(trigger);
    await user.click(await screen.findByRole("option", { name: "Yes No" }));
    expect(trigger).toHaveTextContent(/yes/i);
    expect(trigger).not.toHaveTextContent(/if need be/i);
  });
});

describe("PollSettingsForm response options lock", () => {
  it("stays editable while no response uses the tentative vote", () => {
    render(<TestForm />);
    expect(
      screen.getByRole("combobox", { name: /response options/i }),
    ).not.toBeDisabled();
  });

  it("locks the answer set once a response uses the tentative vote", () => {
    render(<TestForm hasTentativeVotes={true} />);
    expect(
      screen.getByRole("combobox", { name: /response options/i }),
    ).toBeDisabled();
  });

  it("stays editable on a yes/no poll that still holds tentative votes", () => {
    // Only turning the option off is locked. A poll already set to yes/no has
    // nothing left to strand, so switching it back on must stay available.
    render(<TestForm allowTentativeVotes={false} hasTentativeVotes={true} />);
    expect(
      screen.getByRole("combobox", { name: /response options/i }),
    ).not.toBeDisabled();
  });

  it("says why it is locked", () => {
    render(<TestForm hasTentativeVotes={true} />);
    expect(screen.getByText(/locked/i)).toBeInTheDocument();
  });
});
