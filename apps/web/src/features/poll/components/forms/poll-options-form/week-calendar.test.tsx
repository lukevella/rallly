import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, fireEvent, render, screen } from "@/test/test-utils";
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

describe("WeekCalendar clock", () => {
  const originalTimeZone = process.env.TZ;

  // 10:00 on December 16 in Los Angeles, 03:00 on December 17 in Tokyo.
  beforeEach(() => {
    process.env.TZ = "UTC";
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date("2026-12-16T18:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalTimeZone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTimeZone;
    }
  });

  const column = (day: string) => {
    const element = document.querySelector<HTMLElement>(
      `[data-slot="event-calendar-day-column"][data-ec-day="${Date.parse(day)}"]`,
    );
    if (!element) {
      throw new Error(`No column for ${day}`);
    }
    // One pixel per minute.
    element.getBoundingClientRect = () => new DOMRect(0, 0, 100, 24 * 60);
    return element;
  };
  const clickHour = (day: string, hour: number) =>
    fireEvent.click(column(day), { clientX: 50, clientY: hour * 60 });
  const shadedHours = (day: string) =>
    column(day)
      .querySelector<HTMLElement>(".cursor-not-allowed")
      ?.style.height.match(/\* ([\d.]+)/)?.[1];

  it.each([
    ["America/Los_Angeles", "2026-12-16", 9, 12, "10"],
    ["Asia/Tokyo", "2026-12-17", 2, 4, "3"],
  ])("starts available times at the current time in %s", (timeZone, day, pastHour, futureHour, shaded) => {
    const onChange = vi.fn();
    render(<WeekCalendar {...props} timeZone={timeZone} onChange={onChange} />);
    expect(shadedHours(day)).toBe(shaded);
    clickHour(day, pastHour);
    expect(onChange).not.toHaveBeenCalled();
    clickHour(day, futureHour);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("draws the now line at the edge of the past times", () => {
    render(<WeekCalendar {...props} timeZone="America/Los_Angeles" />);
    const line = document.querySelector<HTMLElement>(
      '[data-slot="event-calendar-now-indicator"]',
    );
    expect(line?.style.top).toMatch(/\* 10\)/);
  });

  it("refuses a time that passed after the calendar rendered", () => {
    const onChange = vi.fn();
    render(<WeekCalendar {...props} onChange={onChange} />);
    vi.setSystemTime(new Date("2026-12-16T20:00:00Z"));
    clickHour("2026-12-16", 19);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("extends the shading as time passes", () => {
    render(<WeekCalendar {...props} />);
    expect(shadedHours("2026-12-16")).toBe("18");
    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    expect(shadedHours("2026-12-16")).toBe("19");
  });
});
