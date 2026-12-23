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

  it("shows an inclusive range for the visible week", () => {
    render(<WeekCalendar {...props} />);
    const title = screen.getByText(/2026/, { selector: "span.text-sm" });
    expect(title.textContent).toMatch(/\b13\b.*\b19\b/);
    expect(title.textContent).not.toMatch(/\b20\b/);
  });

  it("shows a single date in the mobile day view", () => {
    const original = window.innerWidth;
    window.innerWidth = 390;
    try {
      render(<WeekCalendar {...props} />);
      const title = screen.getByText(/2026/, { selector: "span.text-sm" });
      expect(title.textContent).toMatch(/16/);
      expect(title.textContent).not.toMatch(/17|\u2013|-/);
    } finally {
      window.innerWidth = original;
    }
  });
});
