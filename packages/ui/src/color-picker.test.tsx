import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ColorPicker } from "./color-picker";

afterEach(cleanup);

async function setup(initialValue = "#336699") {
  const user = userEvent.setup();
  const onChange = vi.fn();
  function Controlled() {
    const [value, setValue] = React.useState(initialValue);
    return (
      <ColorPicker
        aria-label="Brand color"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
    );
  }
  render(<Controlled />);
  await user.click(screen.getByRole("button", { name: "Brand color" }));
  const input = await screen.findByRole<HTMLInputElement>("textbox", {
    name: "Hex color",
  });
  // The popover focuses its first control a moment after it opens, which would
  // take focus from a field already being typed in.
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("slider", { name: "Saturation and brightness" }),
    ),
  );
  const type = async (text: string) => {
    await user.clear(input);
    await user.type(input, text);
  };
  return { user, onChange, input, type };
}

describe("ColorPicker", () => {
  it("opens from the swatch and shows the color", async () => {
    const { input } = await setup();
    expect(input.value).toBe("#336699");
    expect(screen.getByRole("slider", { name: "Hue" })).toBeTruthy();
    expect(
      screen
        .getByRole("slider", { name: "Saturation and brightness" })
        .getAttribute("aria-valuetext"),
    ).toBe("Saturation 67%, brightness 60%");
  });

  it("takes a hex code on Enter", async () => {
    const { user, onChange, type } = await setup();
    await type("#dc2626");
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenLastCalledWith("#dc2626");
  });

  it("takes a hex code without its # on Enter and on blur", async () => {
    const { user, onChange, input, type } = await setup();
    await type("DC2626{Enter}");
    expect(onChange).toHaveBeenLastCalledWith("#dc2626");
    expect(input.value).toBe("#dc2626");
    await type("0f0");
    await user.tab();
    expect(onChange).toHaveBeenLastCalledWith("#00ff00");
    expect(input.value).toBe("#00ff00");
  });

  it("goes back to the color when the text is not one", async () => {
    const { onChange, input, type } = await setup();
    await type("nope{Enter}");
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("#336699");
  });

  it("drops the alpha channel", async () => {
    const { onChange, input, type } = await setup();
    await type("#dc262680{Enter}");
    expect(onChange).toHaveBeenLastCalledWith("#dc2626");
    expect(input.value).toBe("#dc2626");
  });

  it("changes the color with the arrow keys", async () => {
    const { user, onChange } = await setup("#ff0000");
    screen.getByRole("slider", { name: "Hue" }).focus();
    await user.keyboard("{PageUp}");
    expect(onChange).toHaveBeenLastCalledWith("#ff9900");
  });
});
