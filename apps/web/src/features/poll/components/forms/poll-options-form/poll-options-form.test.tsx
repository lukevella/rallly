import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NewEventData } from "@/features/poll/components/forms/types";
import { render, screen } from "@/test/test-utils";
import PollOptionsForm from "./poll-options-form";

vi.mock("@/features/user/client", () => ({
  useUser: () => ({ user: undefined }),
}));

vi.mock("@/features/calendars/client", () => {
  const busy = {
    busyTimes: [
      {
        start: new Date("2099-01-14T17:15:00Z"),
        end: new Date("2099-01-14T17:30:00Z"),
      },
    ],
    problem: null,
    needsEventAccess: false,
  };
  return { useBusyTimes: () => busy, useBusyTimesInPeriods: () => busy };
});

function Harness() {
  const form = useForm<NewEventData>({
    defaultValues: {
      view: "month",
      duration: 60,
      timeZone: "UTC",
      navigationDate: "2099-01-01T12:00:00.000Z",
      options: [
        {
          type: "timeSlot",
          start: "2099-01-05T09:00:00",
          end: "2099-01-05T10:00:00",
        },
        {
          type: "timeSlot",
          start: "2099-01-14T17:00:00",
          end: "2099-01-14T18:00:00",
        },
      ],
    },
  });
  return (
    <FormProvider {...form}>
      <PollOptionsForm />
    </FormProvider>
  );
}

describe("PollOptionsForm busy marker", () => {
  const originalScrollTo = Element.prototype.scrollTo;
  afterEach(() => {
    Element.prototype.scrollTo = originalScrollTo;
    vi.unstubAllGlobals();
  });

  it("opens the week view at the busy option, not the earliest one", async () => {
    // jsdom has none.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo;
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /Conflict/ }));

    const weekTab = screen.getByRole("tab", { name: "Week view" });
    expect(weekTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(weekTab);
    expect(screen.getByText("Wed 14")).toBeDefined();
    // 64px an hour without layout, less 12px that keep the hour label visible.
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 17 * 64 - 12 });
  });
});
