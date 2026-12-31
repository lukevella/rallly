import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, fireEvent, render, screen, within } from "@/test/test-utils";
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

const calendar = { id: "work", name: "Work", color: "#0b8043" };

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

describe("WeekCalendar toolbar title", () => {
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

  const allDay = (date: string) => {
    const start = new Date(date);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const dates = { start: date, end: end.toISOString().slice(0, 10) };
    return { start, end, calendar, event: { title: "Holiday", dates } };
  };

  it("draws the now line at the edge of the past times", () => {
    render(<WeekCalendar {...props} timeZone="America/Los_Angeles" />);
    const line = document.querySelector<HTMLElement>(
      '[data-slot="event-calendar-now-indicator"]',
    );
    expect(line?.style.top).toMatch(/\* 10\)/);
  });

  it("shades busy times on the poll's clock and still lets them be picked", () => {
    const onChange = vi.fn();
    render(
      <WeekCalendar
        {...props}
        timeZone="America/Los_Angeles"
        busyTimes={[
          {
            start: new Date("2026-12-17T18:00:00Z"),
            end: new Date("2026-12-17T19:30:00Z"),
            calendar,
          },
        ]}
        onChange={onChange}
      />,
    );
    const busy = document.querySelectorAll<HTMLElement>(
      '[data-slot="busy-time"]',
    );
    expect(busy).toHaveLength(1);
    expect(column("2026-12-17").contains(busy[0])).toBe(true);
    expect(busy[0].style.top).toMatch(/\* 10\)/);
    expect(busy[0].style.height).toMatch(/\* 1\.5\)/);
    expect(busy[0].style.getPropertyValue("--busy-color")).toBe("#0b8043");
    clickHour("2026-12-17", 10);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("marks only the options that conflict with a busy time", () => {
    const slot = (start: string, end: string) => ({
      type: "timeSlot" as const,
      start: `2026-12-17T${start}:00`,
      end: `2026-12-17T${end}:00`,
    });
    render(
      <WeekCalendar
        {...props}
        timeZone="America/Los_Angeles"
        options={[slot("10:00", "11:00"), slot("12:00", "13:00")]}
        busyTimes={[
          {
            // 10:30 to 12:00, so the second option only touches it.
            start: new Date("2026-12-17T18:30:00Z"),
            end: new Date("2026-12-17T20:00:00Z"),
            calendar,
          },
        ]}
      />,
    );
    const day = column("2026-12-17");
    const icons = day.querySelectorAll('[data-slot="conflict-icon"]');
    expect(icons).toHaveLength(1);
    expect(within(day).getByRole("button", { name: /^Conflict, 10:00/ })).toBe(
      icons[0].closest("button"),
    );
    const colors = [
      ...day.querySelectorAll<HTMLElement>(
        '[data-slot="event-calendar-event"]',
      ),
    ].map((block) => block.style.getPropertyValue("--ec-event-color"));
    expect(colors).toEqual(["var(--color-amber-500)", "var(--color-primary)"]);
  });

  it("shows the organizer's events and still lets their times be picked", () => {
    const onChange = vi.fn();
    const event = { title: "Standup", dates: null };
    render(
      <WeekCalendar
        {...props}
        timeZone="America/Los_Angeles"
        busyTimes={[
          {
            start: new Date("2026-12-17T18:00:00Z"),
            end: new Date("2026-12-17T19:30:00Z"),
            calendar,
            event,
          },
          {
            start: new Date("2026-12-17T21:00:00Z"),
            end: new Date("2026-12-17T22:00:00Z"),
            calendar,
            event: { ...event, title: null },
          },
        ]}
        onChange={onChange}
      />,
    );
    const day = within(column("2026-12-17"));
    const chip = day
      .getByText("Standup")
      .closest<HTMLElement>('[data-slot="event-calendar-event"]');
    expect(chip?.tagName).toBe("DIV");
    expect(chip?.style.getPropertyValue("--ec-event-color")).toBe("#0b8043");
    // An event without a title.
    expect(day.getByText("Busy")).toBeDefined();
    clickHour("2026-12-17", 10);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("has an all-day row only for all-day events", () => {
    const { rerender } = render(<WeekCalendar {...props} />);
    expect(screen.queryByText("All day")).toBeNull();
    rerender(
      <WeekCalendar
        {...props}
        busyTimes={[
          {
            start: new Date("2026-12-17T00:00:00Z"),
            end: new Date("2026-12-18T00:00:00Z"),
            calendar,
            event: {
              title: "Holiday",
              dates: { start: "2026-12-17", end: "2026-12-18" },
            },
          },
        ]}
      />,
    );
    expect(screen.getByText("All day")).toBeDefined();
    expect(screen.getByText("Holiday")).toBeDefined();
  });

  it("keeps the grid when all-day events arrive or leave", () => {
    const { rerender } = render(<WeekCalendar {...props} />);
    const day = column("2026-12-17");
    rerender(<WeekCalendar {...props} busyTimes={[allDay("2026-12-17")]} />);
    expect(screen.getByText("All day")).toBeDefined();
    expect(column("2026-12-17")).toBe(day);
    rerender(<WeekCalendar {...props} busyTimes={[]} />);
    expect(screen.queryByText("All day")).toBeNull();
    expect(column("2026-12-17")).toBe(day);
  });

  it("has no all-day row for an all-day event in another week", () => {
    render(<WeekCalendar {...props} busyTimes={[allDay("2026-12-22")]} />);
    expect(screen.queryByText("All day")).toBeNull();
  });

  it("shows an event that lasts a second more than a day", () => {
    render(
      <WeekCalendar
        {...props}
        timeZone="UTC"
        busyTimes={[
          {
            start: new Date("2026-12-17T09:00:00Z"),
            end: new Date("2026-12-18T09:00:01Z"),
            calendar,
            event: { title: "Hackathon", dates: null },
          },
        ]}
      />,
    );
    expect(screen.getByText("Hackathon")).toBeDefined();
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

  it("refuses a repeated time whose first occurrence has passed", () => {
    // New York reads 01:15 for the second time. 01:30 saves as its first
    // occurrence, 45 minutes ago.
    vi.setSystemTime(new Date("2026-11-01T06:15:00Z"));
    const onChange = vi.fn();
    render(
      <WeekCalendar
        {...props}
        date={new Date("2026-11-01T12:00:00Z")}
        timeZone="America/New_York"
        onChange={onChange}
      />,
    );
    expect(shadedHours("2026-11-01")).toBe("2");
    clickHour("2026-11-01", 1.5);
    expect(onChange).not.toHaveBeenCalled();
    clickHour("2026-11-01", 2);
    expect(onChange).toHaveBeenCalledOnce();
  });

  const openPicker = () =>
    fireEvent.click(screen.getByRole("button", { name: "Dec 2026" }));
  const pickerDay = (name: RegExp) =>
    within(screen.getByRole("dialog")).getByRole("button", { name });

  it("starts the date picker at the poll's today", () => {
    // Still December 19 in Los Angeles.
    vi.setSystemTime(new Date("2026-12-20T01:00:00Z"));
    render(<WeekCalendar {...props} timeZone="America/Los_Angeles" />);
    openPicker();
    expect(pickerDay(/December 18th/)).toHaveProperty("disabled", true);
    expect(pickerDay(/December 19th/)).toHaveProperty("disabled", false);
  });

  it("lets the date picker reach an existing past option", () => {
    render(
      <WeekCalendar
        {...props}
        options={[
          {
            type: "timeSlot",
            start: "2026-12-08T10:00:00",
            end: "2026-12-08T11:00:00",
          },
        ]}
      />,
    );
    openPicker();
    expect(pickerDay(/December 7th/)).toHaveProperty("disabled", true);
    expect(pickerDay(/December 8th/)).toHaveProperty("disabled", false);
  });

  describe("resizing an option that has started", () => {
    const resize = (edge: "start" | "end", from: number, to: number) => {
      const onChange = vi.fn();
      render(
        <WeekCalendar
          {...props}
          options={[
            {
              type: "timeSlot",
              start: "2026-12-16T16:00:00",
              end: "2026-12-16T19:00:00",
            },
          ]}
          onChange={onChange}
        />,
      );
      const handle = column("2026-12-16").querySelector(
        `[data-slot="event-calendar-resize-handle"][data-edge="${edge}"]`,
      );
      if (!handle) {
        throw new Error(`No ${edge} handle`);
      }
      // jsdom has no PointerEvent, so fireEvent.pointer* would drop the
      // coordinates.
      const pointer = (type: string, hour: number) =>
        new MouseEvent(type, {
          bubbles: true,
          clientX: 50,
          clientY: hour * 60,
        });
      fireEvent(handle, pointer("pointerdown", from));
      fireEvent(window, pointer("pointermove", to));
      fireEvent(window, pointer("pointerup", to));
      return onChange;
    };

    it("moves the end", () => {
      expect(resize("end", 19, 20)).toHaveBeenCalledWith([
        expect.objectContaining({
          start: "2026-12-16T16:00:00",
          end: "2026-12-16T20:00:00",
        }),
      ]);
    });

    it("refuses another past start", () => {
      expect(resize("start", 16, 17)).not.toHaveBeenCalled();
    });
  });
});
