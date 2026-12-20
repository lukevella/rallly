import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
import MonthCalendar from "./month-calendar";

vi.mock("@/features/user/client", () => ({ useUser: () => ({ user: null }) }));

function Wrapper({ children }: { children: React.ReactNode }) {
  const form = useForm();
  return (
    <I18nProvider locale="en" resources={{}}>
      <FormProvider {...form}>{children}</FormProvider>
    </I18nProvider>
  );
}

it("keeps a slot's own duration when moving its start with mixed durations", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  let duration = 30;
  const other = {
    type: "timeSlot" as const,
    start: "2027-12-24T14:00:00",
    end: "2027-12-24T14:30:00",
  };
  render(
    <MonthCalendar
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
      onNavigate={vi.fn()}
    />,
    { wrapper: Wrapper },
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
