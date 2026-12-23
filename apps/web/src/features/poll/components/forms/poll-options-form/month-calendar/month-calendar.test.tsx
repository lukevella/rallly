import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NewEventData } from "@/features/poll/components/forms/types";
import { render, screen } from "@/test/test-utils";
import type { DateTimeOption } from "../types";
import MonthCalendar from "./month-calendar";

vi.mock("@/features/user/client", () => ({
  useUser: () => ({ user: undefined }),
}));

function Harness({
  options,
  onChange,
}: {
  options: DateTimeOption[];
  onChange: (options: DateTimeOption[]) => void;
}) {
  const form = useForm<NewEventData>();
  return (
    <FormProvider {...form}>
      <MonthCalendar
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

describe("MonthCalendar apply to all dates", () => {
  const timeSlot = (start: string, end: string): DateTimeOption => ({
    type: "timeSlot",
    start,
    end,
  });

  it("copies each slot with its own duration", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <Harness
        options={[
          timeSlot("2026-12-24T14:00:00", "2026-12-24T16:00:00"),
          timeSlot("2026-12-24T15:00:00", "2026-12-24T15:30:00"),
          timeSlot("2026-12-24T23:00:00", "2026-12-25T01:00:00"),
          slot("2026-12-31"),
        ]}
        onChange={onChange}
      />,
    );

    await user.click(screen.getAllByLabelText("More options")[0]);
    await user.click(await screen.findByText("Apply to all dates"));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([
      timeSlot("2026-12-24T14:00:00", "2026-12-24T16:00:00"),
      timeSlot("2026-12-24T15:00:00", "2026-12-24T15:30:00"),
      timeSlot("2026-12-24T23:00:00", "2026-12-25T01:00:00"),
      timeSlot("2026-12-31T14:00:00", "2026-12-31T16:00:00"),
      timeSlot("2026-12-31T15:00:00", "2026-12-31T15:30:00"),
      timeSlot("2026-12-31T23:00:00", "2027-01-01T01:00:00"),
    ]);
  });
});
