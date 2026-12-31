import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BusyCalendar } from "@/features/calendars/types";
import type { NewEventData } from "@/features/poll/components/forms/types";
import { render, screen, within } from "@/test/test-utils";
import type { DateTimeOption, TimeOption } from "../types";
import MonthCalendar from "./month-calendar";

vi.mock("@/features/user/client", () => ({
  useUser: () => ({ user: undefined }),
}));

function Harness({
  options,
  onChange = () => {},
  ...props
}: {
  options: DateTimeOption[];
  onChange?: (options: DateTimeOption[]) => void;
  conflictsOf?: (option: TimeOption) => BusyCalendar[];
  onShowInWeekView?: (option: TimeOption) => void;
}) {
  const form = useForm<NewEventData>();
  return (
    <FormProvider {...form}>
      <MonthCalendar
        {...props}
        options={options}
        onNavigate={() => {}}
        onChange={onChange}
        duration={60}
        onChangeDuration={() => {}}
        date={new Date("2026-12-01T12:00:00")}
      />
    </FormProvider>
  );
}

const slot = (day: string): DateTimeOption => ({
  type: "timeSlot",
  start: `${day}T09:00:00`,
  end: `${day}T10:00:00`,
});

describe("MonthCalendar delete date", () => {
  const originalTimeZone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = originalTimeZone;
  });

  it.each([
    "America/New_York",
    "UTC",
    "Asia/Kathmandu",
  ])("removes only the selected day in %s", async (timeZone) => {
    process.env.TZ = timeZone;
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <Harness
        options={[slot("2026-12-24"), slot("2026-12-25")]}
        onChange={onChange}
      />,
    );

    const cards = screen.getAllByLabelText("More options");
    expect(cards).toHaveLength(2);
    await user.click(cards[1]);
    await user.click(await screen.findByText("Delete date"));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([slot("2026-12-24")]);
  });
});

describe("MonthCalendar busy marker", () => {
  it("marks only the busy option and shows it in the week view", async () => {
    const onShowInWeekView = vi.fn();
    const user = userEvent.setup();
    render(
      <Harness
        options={[slot("2026-12-24"), slot("2026-12-25")]}
        conflictsOf={(option) =>
          option.start.startsWith("2026-12-25")
            ? [
                { id: "work", name: "Work", color: "#0b8043" },
                { id: "home", name: "Home", color: null },
              ]
            : []
        }
        onShowInWeekView={onShowInWeekView}
      />,
    );

    const marker = screen.getByRole("button", {
      name: "Conflicts with Work and Home. Show in week view",
    });
    await user.hover(marker);
    const tooltip = await screen.findByText("Conflicts with");
    const names = within(tooltip.parentElement as HTMLElement)
      .getAllByRole("listitem", { hidden: true })
      .map((item) => item.textContent);
    expect(names).toEqual(["Work", "Home"]);

    await user.click(marker);

    expect(onShowInWeekView).toHaveBeenCalledExactlyOnceWith(
      slot("2026-12-25"),
    );
  });
});
