import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type * as React from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./tooltip";

function Example(props: React.ComponentProps<typeof Tooltip>) {
  return (
    <Tooltip {...props}>
      <TooltipTrigger aria-label="Copy link">icon</TooltipTrigger>
      <TooltipContent>Copies the invite link</TooltipContent>
    </Tooltip>
  );
}

const content = () => screen.queryByText("Copies the invite link");

function hover() {
  fireEvent.pointerEnter(screen.getByRole("button"), { pointerType: "mouse" });
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("Tooltip", () => {
  // One clock for every test: ui-sdk remembers when a tooltip last closed, and
  // a clock that starts over makes that look like a moment ago.
  beforeAll(() => {
    vi.useFakeTimers();
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  afterEach(async () => {
    cleanup();
    // Past the time in which the next tooltip opens without a delay.
    await vi.advanceTimersByTimeAsync(1000);
  });

  it("is in the page only while it's open", async () => {
    render(<Example />);
    expect(content()).toBeNull();

    hover();
    await wait(500);
    expect(content()).toBeNull();
    await wait(200);
    expect(content()?.hasAttribute("data-open")).toBe(true);

    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    await wait(50);
    expect(content()).toBeNull();
  });

  it("opens at once with no delay", async () => {
    render(<Example delay={0} />);
    hover();
    await wait(1);
    expect(content()).not.toBeNull();
  });

  it("takes its delay from the provider, unless it sets its own", async () => {
    const { unmount } = render(
      <TooltipProvider delay={0}>
        <Example />
      </TooltipProvider>,
    );
    hover();
    await wait(1);
    expect(content()).not.toBeNull();
    unmount();
    await wait(1000);

    render(
      <TooltipProvider delay={0}>
        <Example delay={300} />
      </TooltipProvider>,
    );
    hover();
    await wait(100);
    expect(content()).toBeNull();
    await wait(250);
    expect(content()).not.toBeNull();
  });

  it("stays closed when disabled or when the open is canceled", async () => {
    const { rerender } = render(<Example delay={0} disabled />);
    hover();
    await wait(50);
    expect(content()).toBeNull();

    rerender(
      <Example delay={0} onOpenChange={(_, details) => details.cancel()} />,
    );
    fireEvent.pointerLeave(screen.getByRole("button"));
    hover();
    await wait(50);
    expect(content()).toBeNull();
  });

  it("closes when it becomes disabled, and stays closed when enabled", async () => {
    const { rerender } = render(<Example delay={0} />);
    hover();
    await wait(50);
    expect(content()).not.toBeNull();

    rerender(<Example delay={0} disabled />);
    await wait(50);
    expect(content()).toBeNull();

    rerender(<Example delay={0} />);
    await wait(50);
    expect(content()).toBeNull();

    fireEvent.pointerLeave(screen.getByRole("button"));
    hover();
    await wait(50);
    expect(content()).not.toBeNull();
  });

  it("closes when it becomes disabled while its open prop is true", async () => {
    const { rerender } = render(<Example open />);
    await wait(50);
    expect(content()).not.toBeNull();

    rerender(<Example open disabled />);
    await wait(50);
    expect(content()).toBeNull();
  });
});
