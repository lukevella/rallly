import { fireEvent, render } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  EventCalendar,
  EventCalendarContent,
  EventCalendarDayView,
} from "./event-calendar";

// jsdom has no layout APIs; the grid only needs them to exist.
beforeAll(() => {
  Element.prototype.scrollTo ??= () => {};
  Element.prototype.getAnimations ??= () => [];
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const hour = (h: number) => h * 60;

const renderDay = (
  canSelectSlot: (slot: { start: Date }) => boolean = ({ start }) =>
    start >= new Date("2026-11-04T10:00:00Z"),
) => {
  const onSelectSlot = vi.fn();
  const { container } = render(
    <EventCalendar
      events={[]}
      date={new Date("2026-11-04T12:00:00Z")}
      defaultView="day"
      views={["day"]}
      timeZone="UTC"
      canSelectSlot={canSelectSlot}
      onSelectSlot={onSelectSlot}
    >
      <EventCalendarContent components={{ day: EventCalendarDayView }} />
    </EventCalendar>,
  );
  const column = container.querySelector(
    '[data-slot="event-calendar-day-column"]',
  ) as HTMLElement;
  // One pixel per minute.
  column.getBoundingClientRect = () => new DOMRect(0, 0, 100, hour(24));
  return { column, onSelectSlot };
};

// jsdom has no PointerEvent, so fireEvent.pointer* would drop the coordinates.
const pointer = (type: string, y: number) =>
  new MouseEvent(type, { bubbles: true, clientX: 50, clientY: y });
const press = (column: HTMLElement, y: number) =>
  fireEvent(column, pointer("pointerdown", y));
const dragTo = (y: number) => fireEvent(window, pointer("pointermove", y));
const release = (y: number) => fireEvent(window, pointer("pointerup", y));

describe("slot selection", () => {
  it("selects nothing when the drag ends on a refused range", () => {
    const { column, onSelectSlot } = renderDay();
    press(column, hour(12));
    dragTo(hour(11));
    dragTo(hour(9));
    release(hour(9));
    expect(onSelectSlot).not.toHaveBeenCalled();
  });

  it("selects the range when the drag comes back to an allowed one", () => {
    const { column, onSelectSlot } = renderDay();
    press(column, hour(12));
    dragTo(hour(11));
    dragTo(hour(9));
    dragTo(hour(11));
    release(hour(11));
    expect(onSelectSlot).toHaveBeenCalledOnce();
    expect(onSelectSlot.mock.calls[0][0].start).toEqual(
      new Date("2026-11-04T11:00:00Z"),
    );
    expect(onSelectSlot.mock.calls[0][0].end).toEqual(
      new Date("2026-11-04T12:15:00Z"),
    );
  });

  it("selects nothing when the range is refused by the time of release", () => {
    let allowed = true;
    const { column, onSelectSlot } = renderDay(() => allowed);
    press(column, hour(12));
    dragTo(hour(11));
    allowed = false;
    release(hour(11));
    expect(onSelectSlot).not.toHaveBeenCalled();
  });
});
