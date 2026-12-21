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
  duration = 60,
  onChangeDuration = () => {},
  date = new Date("2026-12-01T12:00:00"),
}: {
  options: DateTimeOption[];
  onChange: (options: DateTimeOption[]) => void;
  duration?: number;
  onChangeDuration?: (duration: number) => void;
  date?: Date;
}) {
  const form = useForm<NewEventData>();
  return (
    <FormProvider {...form}>
      <MonthCalendar
        options={options}
        onNavigate={() => {}}
        onChange={onChange}
        duration={duration}
        onChangeDuration={onChangeDuration}
        date={date}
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

it("keeps a slot's own duration when moving its start with mixed durations", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  let duration = 30;
  const other: DateTimeOption = {
    type: "timeSlot",
    start: "2027-12-24T14:00:00",
    end: "2027-12-24T14:30:00",
  };
  render(
    <Harness
      date={new Date("2027-12-24T12:00:00")}
      options={[
        {
          type: "timeSlot",
          start: "2027-12-24T12:00:00",
          end: "2027-12-24T14:00:00",
        },
        other,
      ]}
      duration={duration}
      onChange={onChange}
      onChangeDuration={(minutes) => {
        duration = minutes;
      }}
    />,
  );

  await user.click(screen.getAllByRole("spinbutton")[0]);
  await user.keyboard("{ArrowUp}");
  expect(onChange).toHaveBeenCalledWith([
    {
      type: "timeSlot",
      start: "2027-12-24T13:00:00",
      end: "2027-12-24T15:00:00",
    },
    other,
  ]);
  expect(duration).toBe(30);
});
