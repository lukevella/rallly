import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TimeInputHourCycle } from "./time-input";
import { TimeInput } from "./time-input";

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
    <>
      <TimeInput
        aria-label="Start time"
        locale="en-US"
        value={value}
        hourCycle={hourCycle}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
      <output data-testid="value">{value}</output>
    </>
  );
}

const setup = (
  initialValue: string | null,
  hourCycle: TimeInputHourCycle,
  onChange?: (value: string) => void,
) => {
  const user = userEvent.setup();
  render(
    <ControlledTimeInput
      initialValue={initialValue}
      hourCycle={hourCycle}
      onChange={onChange}
    />,
  );
  const [hour, minute, dayPeriod] = screen.getAllByRole("spinbutton");
  return {
    user,
    hour,
    minute,
    dayPeriod,
    value: () => screen.getByTestId("value").textContent,
  };
};

describe("TimeInput", () => {
  it("is a group named by its label", () => {
    setup("14:30", 24);
    expect(screen.getByRole("group", { name: "Start time" })).toBeTruthy();
  });

  it("marks every segment invalid when isInvalid is set", () => {
    render(<TimeInput aria-label="Start time" value="14:30" isInvalid />);
    for (const segment of screen.getAllByRole("spinbutton")) {
      expect(segment.getAttribute("aria-invalid")).toBe("true");
    }
  });

  it("keeps a cleared segment empty until it is filled again", async () => {
    const onChange = vi.fn();
    const { user, hour, value } = setup("14:30", 24, onChange);
    await user.click(hour);
    await user.keyboard("{Delete}");
    expect((hour as HTMLInputElement).value).toBe("");
    await user.keyboard("09");
    expect(onChange).toHaveBeenLastCalledWith("09:30");
    expect(value()).toBe("09:30");
  });

  it("empties every segment when the value is reset to null", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <TimeInput aria-label="Start time" value="14:30" />,
    );
    const [hour] = screen.getAllByRole("spinbutton");
    await user.click(hour as HTMLElement);
    await user.keyboard("{Delete}");
    rerender(<TimeInput aria-label="Start time" value={null} />);
    for (const segment of screen.getAllByRole("spinbutton")) {
      expect((segment as HTMLInputElement).value).toBe("");
    }
  });

  it("keeps the time when the hour cycle changes after an edit", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <TimeInput
        aria-label="Start time"
        locale="en-US"
        value="14:30"
        hourCycle={12}
        onChange={onChange}
      />,
    );
    const [, minute] = screen.getAllByRole("spinbutton");
    await user.click(minute as HTMLElement);
    await user.keyboard("{Delete}");
    rerender(
      <TimeInput
        aria-label="Start time"
        locale="en-US"
        value="14:30"
        hourCycle={24}
        onChange={onChange}
      />,
    );
    const [hour, nextMinute] = screen.getAllByRole("spinbutton");
    expect(hour?.getAttribute("aria-valuenow")).toBe("14");
    await user.click(nextMinute as HTMLElement);
    await user.keyboard("45");
    expect(onChange).toHaveBeenLastCalledWith("14:45");
  });

  it("does not call onChange while a segment is empty", async () => {
    const onChange = vi.fn();
    const { user, hour } = setup("14:30", 24, onChange);
    await user.click(hour);
    await user.keyboard("{Delete}");
    expect(onChange).not.toHaveBeenCalled();
    expect(hour?.getAttribute("aria-valuenow")).toBeNull();
  });
});

describe("TimeInput (24-hour)", () => {
  it("renders hour and minute spinbuttons without a day period", () => {
    const { hour, minute } = setup("14:30", 24);
    expect(screen.getAllByRole("spinbutton")).toHaveLength(2);
    expect(hour?.getAttribute("aria-valuenow")).toBe("14");
    expect(minute?.getAttribute("aria-valuenow")).toBe("30");
  });

  it("accepts typed hours and minutes", async () => {
    const { user, hour, value } = setup("14:30", 24);
    await user.click(hour as HTMLElement);
    await user.keyboard("0945");
    expect(value()).toBe("09:45");
  });

  it("steps the focused segment with the arrow keys", async () => {
    const { user, hour, minute, value } = setup("14:30", 24);
    await user.click(hour as HTMLElement);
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
    await user.click(hour as HTMLElement);
    await user.keyboard("{ArrowUp}");
    expect(value()).toBe("00:00");
  });
});

describe("TimeInput (12-hour)", () => {
  it("shows the 12-hour reading and a day period segment", () => {
    const { hour, dayPeriod } = setup("14:30", 12);
    expect(screen.getAllByRole("spinbutton")).toHaveLength(3);
    expect((hour as HTMLInputElement).value).toBe("02");
    expect((dayPeriod as HTMLInputElement).value).toBe("PM");
  });

  it("keeps the day period when typing an hour", async () => {
    const { user, hour, value } = setup("14:30", 12);
    await user.click(hour as HTMLElement);
    await user.keyboard("0915");
    expect(value()).toBe("21:15");
  });

  it("sets the day period with a or p", async () => {
    const { user, dayPeriod, value } = setup("14:30", 12);
    await user.click(dayPeriod as HTMLElement);
    await user.keyboard("a");
    expect(value()).toBe("02:30");
    await user.keyboard("p");
    expect(value()).toBe("14:30");
  });

  it("moves from minutes to the day period and toggles it with arrows", async () => {
    const { user, minute, dayPeriod, value } = setup("09:00", 12);
    await user.click(minute as HTMLElement);
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(dayPeriod);
    await user.keyboard("{ArrowUp}");
    expect(value()).toBe("21:00");
    await user.keyboard("{ArrowDown}");
    expect(value()).toBe("09:00");
  });
});
