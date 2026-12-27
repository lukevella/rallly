import { beforeAll, describe, expect, it } from "vitest";
import { render, screen } from "@/test/test-utils";
import type { DateTimePickerProps } from "./types";
import WeekCalendar from "./week-calendar";

const props: DateTimePickerProps = {
  options: [],
  date: new Date("2026-12-16T12:00:00Z"),
  onNavigate: () => {},
  onChange: () => {},
  onChangeDuration: () => {},
  duration: 60,
} as unknown as DateTimePickerProps;

describe("WeekCalendar toolbar title", () => {
  beforeAll(() => {
    Element.prototype.scrollTo = () => {};
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  it("shows the month of the visible week", () => {
    render(<WeekCalendar {...props} />);
    expect(screen.getByRole("button", { name: "Dec 2026" })).toBeDefined();
  });

  it("shows both months for a week across two months", () => {
    render(<WeekCalendar {...props} date={new Date("2026-12-30T12:00:00Z")} />);
    const title = screen.getByRole("button", { name: /Dec.*Jan/ });
    expect(title.textContent).not.toMatch(/Feb/);
  });

  // Saturday February 28 closes this week, so its exclusive end is March 1.
  it("doesn't name the month after the last visible day", () => {
    render(<WeekCalendar {...props} date={new Date("2026-02-25T12:00:00Z")} />);
    expect(screen.getByRole("button", { name: "Feb 2026" })).toBeDefined();
  });

  it("shows a single date in the mobile day view", () => {
    const original = window.innerWidth;
    window.innerWidth = 390;
    try {
      render(<WeekCalendar {...props} />);
      const title = screen.getByRole("button", { name: /2026/ });
      expect(title.textContent).toMatch(/16/);
      expect(title.textContent).not.toMatch(/17|\u2013|-/);
    } finally {
      window.innerWidth = original;
    }
  });
});

describe("WeekCalendar past times", () => {
  const past = {
    type: "timeSlot",
    start: "2020-01-08T10:00:00",
    end: "2020-01-08T11:00:00",
    duration: 60,
  } as const;
  const previous = () => screen.getByRole("button", { name: "Previous week" });
  const today = () => screen.getByRole("button", { name: "Today" });

  it("stops at the week holding today", () => {
    render(<WeekCalendar {...props} date={new Date()} />);
    expect(previous()).toHaveProperty("disabled", true);
    expect(today()).toHaveProperty("disabled", true);
  });

  it("can go back from a later week", () => {
    const later = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000);
    render(<WeekCalendar {...props} date={later} />);
    expect(previous()).toHaveProperty("disabled", false);
    expect(today()).toHaveProperty("disabled", false);
  });

  it("can go back to an existing past option", () => {
    render(<WeekCalendar {...props} options={[past]} date={new Date()} />);
    expect(previous()).toHaveProperty("disabled", false);
  });
});
