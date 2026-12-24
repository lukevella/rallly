import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "./dialog";
import { TopLayer } from "./popup-layer";

afterEach(cleanup);

describe("TopLayer in a browser without the Popover API", () => {
  const { showPopover, hidePopover } = HTMLElement.prototype;
  const { matches } = Element.prototype;

  beforeEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
    Reflect.deleteProperty(HTMLElement.prototype, "hidePopover");
    Element.prototype.matches = function (this: Element, selector: string) {
      if (selector === ":popover-open") {
        throw new DOMException("Not a valid selector", "SyntaxError");
      }
      return matches.call(this, selector);
    } as typeof matches;
  });

  afterEach(() => {
    cleanup();
    Object.assign(HTMLElement.prototype, { showPopover, hidePopover });
    Element.prototype.matches = matches;
  });

  it("renders its children above the page, and unmounts", () => {
    const { unmount } = render(<TopLayer data-testid="layer">Saved</TopLayer>);

    expect(screen.getByText("Saved")).toBeTruthy();
    expect(screen.getByTestId("layer").style.zIndex).toBe("2147483647");
    expect(unmount).not.toThrow();
  });

  it("lets a dialog open and close beside it", () => {
    const page = (open: boolean) => (
      <>
        <TopLayer>Saved</TopLayer>
        <Dialog open={open}>
          <DialogContent>
            <DialogTitle>Rename</DialogTitle>
          </DialogContent>
        </Dialog>
      </>
    );
    const { rerender } = render(page(true));

    expect(screen.getByRole("dialog", { name: "Rename" })).toBeTruthy();
    expect(() => rerender(page(false))).not.toThrow();
  });
});
