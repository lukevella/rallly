"use client";

import {
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerInput,
  ColorPicker as ColorPickerPrimitive,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatch,
  createColorPickerController,
} from "@ui-sdk/react/color-picker";
import * as React from "react";
import { Button } from "./button";
import { Input } from "./input";
import { cn } from "./lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

export type ColorPickerProps = {
  /** A `#rrggbb` color. */
  value: string;
  /** Called with a `#rrggbb` color, on every step of a drag. */
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
  /** Localized accessible name for the hex input. */
  hexInputLabel?: string;
  /** Localized accessible name for the saturation and brightness area. */
  areaLabel?: string;
  /** Localized reading of the area's position, from two percentages. */
  areaValueText?: (value: { saturation: number; brightness: number }) => string;
  /** Localized accessible name for the hue slider. */
  hueLabel?: string;
  /**
   * Localized fallback name for the swatch trigger, used when no
   * `aria-labelledby` is given.
   */
  "aria-label"?: string;
  /** Applied to the swatch trigger, which is the control an external label names. */
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
};

const thumbClassName =
  "size-4 rounded-full border-2 border-white bg-(--color-picker-color) shadow-md outline-none focus-visible:ring-2 focus-visible:ring-offset-1";

export function ColorPicker({
  value,
  onChange,
  className,
  disabled,
  hexInputLabel = "Hex color",
  areaLabel = "Saturation and brightness",
  areaValueText = ({ saturation, brightness }) =>
    `Saturation ${saturation}%, brightness ${brightness}%`,
  hueLabel = "Hue",
  "aria-label": label = "Choose color",
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
}: ColorPickerProps) {
  const [controller] = React.useState(() => createColorPickerController());

  // The input only reads CSS colors, and a hex code is often pasted without
  // its "#". Runs ahead of the input's own commit, which then shows the value.
  const commitBareHex = (text: string) => {
    if (/^\s*([\da-f]{3}|[\da-f]{6})\s*$/i.test(text)) {
      controller.setValue(`#${text.trim()}`);
    }
  };

  return (
    <ColorPickerPrimitive
      controller={controller}
      value={value}
      // A typed color can carry an alpha channel, written as two more digits.
      onValueChange={(next) => onChange(next.slice(0, 7))}
      disabled={disabled}
    >
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="default"
              size="icon"
              disabled={disabled}
              className={className}
              aria-labelledby={labelledBy}
              aria-describedby={describedBy}
              {...(labelledBy ? {} : { "aria-label": label })}
            />
          }
        >
          <ColorPickerSwatch className="size-5 rounded-full border border-black/10 bg-(--color-picker-color)" />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-48">
          <ColorPickerArea className="bg-(image:--color-area-background) h-37 w-full rounded-md">
            <ColorPickerAreaThumb
              aria-label={areaLabel}
              render={(props, { color }) => {
                const [, saturation, brightness] = color.coords;
                // Spread with the props, which carry the slider role it needs.
                const sliderProps = {
                  ...props,
                  "aria-valuetext": areaValueText({
                    saturation: Math.round(saturation ?? 0),
                    brightness: Math.round(brightness ?? 0),
                  }),
                };
                return <div {...sliderProps} />;
              }}
              className={cn(
                thumbClassName,
                "-translate-x-1/2 -translate-y-1/2 rtl:translate-x-1/2",
              )}
            />
          </ColorPickerArea>
          <ColorPickerSlider
            channel="hue"
            className="bg-(image:--color-slider-spectrum) mt-2 h-3 w-full rounded-full"
          >
            <ColorPickerSliderThumb
              aria-label={hueLabel}
              className={cn(
                thumbClassName,
                "top-1/2 -translate-x-1/2 -translate-y-1/2 rtl:translate-x-1/2",
              )}
            />
          </ColorPickerSlider>
          <ColorPickerInput
            aria-label={hexInputLabel}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                commitBareHex(event.currentTarget.value);
              }
            }}
            onBlur={(event) => commitBareHex(event.currentTarget.value)}
            className="mt-2 h-8 w-full font-mono text-sm uppercase"
            render={<Input />}
          />
        </PopoverContent>
      </Popover>
    </ColorPickerPrimitive>
  );
}
