import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { I18nProvider } from "react-aria-components";
import { afterEach, describe, expect, it } from "vitest";

import type { TimeInputHourCycle } from "./time-input";
import {
  formatTimeString,
  parseTimeString,
  setDayPeriod,
  TimeInput,
} from "./time-input";

afterEach(cleanup);

function ControlledTimeInput({
  initialValue,
  hourCycle,
  onChange,
}: {
  initialValue: string | null;
  hourCycle: TimeInputHourCycle;
  onChange?: (value: string) => void;
}) {
  const [value, setValue] = React.useState(initialValue);
  return (
    <I18nProvider locale="en-US">
      <TimeInput
        aria-label="Start time"
        value={value}
        hourCycle={hourCycle}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
      <output data-testid="value">{value}</output>
    </I18nProvider>
  );
}

const setup = (initialValue: string | null, hourCycle: TimeInputHourCycle) => {
  const user = userEvent.setup();
  render(
    <ControlledTimeInput initialValue={initialValue} hourCycle={hourCycle} />,
  );
  const [hour, minute] = screen.getAllByRole("spinbutton");
  return {
    user,
    hour,
    minute,
    value: () => screen.getByTestId("value").textContent,
  };
};

describe("time string helpers", () => {
  it("parses HH:mm and rejects anything else", () => {
    expect(parseTimeString("09:05")).toEqual({ hour: 9, minute: 5 });
    expect(parseTimeString("23:59:00")).toEqual({ hour: 23, minute: 59 });
    expect(parseTimeString("24:00")).toBeNull();
    expect(parseTimeString("noon")).toBeNull();
    expect(parseTimeString("09:30xyz")).toBeNull();
    expect(parseTimeString(null)).toBeNull();
  });

  it("formats with leading zeros", () => {
    expect(formatTimeString({ hour: 7, minute: 3 })).toBe("07:03");
  });

  it("moves an hour between halves of the day", () => {
    expect(setDayPeriod(9, "pm")).toBe(21);
    expect(setDayPeriod(12, "am")).toBe(0);
    expect(setDayPeriod(0, "pm")).toBe(12);
    expect(setDayPeriod(15, "pm")).toBe(15);
  });
});

describe("TimeInput (24-hour)", () => {
  it("renders hour and minute spinbuttons without a day period", () => {
    const { hour, minute } = setup("14:30", 24);
    expect(hour).toHaveProperty("ariaValueNow", "14");
    expect(minute).toHaveProperty("ariaValueNow", "30");
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("accepts typed hours and minutes", async () => {
    const { user, hour, value } = setup("14:30", 24);
    await user.click(hour);
    await user.keyboard("0945");
    expect(value()).toBe("09:45");
  });

  it("steps the focused segment with the arrow keys", async () => {
    const { user, hour, minute, value } = setup("14:30", 24);
    await user.click(hour);
    await user.keyboard("{ArrowUp}");
    expect(value()).toBe("15:30");
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(minute);
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(value()).toBe("15:28");
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(hour);
  });

  it("wraps past midnight", async () => {
    const { user, hour, value } = setup("23:00", 24);
    await user.click(hour);
    await user.keyboard("{ArrowUp}");
    expect(value()).toBe("00:00");
  });
});

describe("TimeInput (12-hour)", () => {
  it("shows the 12-hour reading and the day period in a select", () => {
    const { hour } = setup("14:30", 12);
    expect(hour).toHaveProperty("ariaValueText", "2 PM");
    expect(screen.getAllByRole("spinbutton")).toHaveLength(2);
    expect(screen.getByRole("combobox").textContent).toContain("PM");
  });

  it("keeps the day period when typing an hour", async () => {
    const { user, hour, value } = setup("14:30", 12);
    await user.click(hour);
    await user.keyboard("0915");
    expect(value()).toBe("21:15");
  });

  it("sets the day period with a or p from any segment", async () => {
    const { user, minute, value } = setup("14:30", 12);
    await user.click(minute);
    await user.keyboard("a");
    expect(value()).toBe("02:30");
    await user.keyboard("p");
    expect(value()).toBe("14:30");
  });

  it("moves from minutes to the day period and toggles it with arrows", async () => {
    const { user, minute, value } = setup("09:00", 12);
    const period = screen.getByRole("combobox");
    await user.click(minute);
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(period);
    await user.keyboard("{ArrowUp}");
    expect(value()).toBe("21:00");
    expect(screen.queryByRole("listbox")).toBeNull();
    await user.keyboard("{ArrowDown}");
    expect(value()).toBe("09:00");
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(minute);
  });

  it("picks the day period from the list", async () => {
    const { user, value } = setup("09:00", 12);
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: "PM" }));
    expect(value()).toBe("21:00");
  });

  it("labels the day period select with the field's label", () => {
    setup("09:00", 12);
    expect(
      screen.getByRole("combobox", { name: "Start time, AM/PM" }),
    ).toBeTruthy();
  });
});
