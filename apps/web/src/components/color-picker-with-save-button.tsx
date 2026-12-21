"use client";

import { Button } from "@rallly/ui/button";
import { ColorPicker } from "@rallly/ui/color-picker";
import type React from "react";
import { Trans, useTranslation } from "@/i18n/client";

/**
 * Color swatch that opens a picker popover, with save and optional
 * reset-to-default actions beside it. Save shows while `isDirty`; reset
 * shows when `onReset` is passed and `showReset` is true. `saveBadge`
 * renders inside the save button, e.g. a plan badge.
 */
export function ColorPickerWithSaveButton({
  value,
  onChange,
  isDirty,
  isSaving,
  onSave,
  saveBadge,
  onReset,
  showReset = false,
  disabled = false,
  "aria-labelledby": labelledBy,
}: {
  /** A `#rrggbb` color. */
  value: string;
  onChange: (color: string) => void;
  isDirty: boolean;
  isSaving: boolean;
  onSave: () => void;
  saveBadge?: React.ReactNode;
  onReset?: () => void;
  showReset?: boolean;
  disabled?: boolean;
  "aria-labelledby"?: string;
}) {
  const { t } = useTranslation();

  return (
    // Named group so each row's save and reset buttons say which color
    // they act on when a page has more than one picker.
    <fieldset aria-labelledby={labelledBy} className="flex items-center gap-2">
      {onReset && showReset ? (
        <Button
          variant="ghost"
          onClick={onReset}
          disabled={disabled || isSaving}
        >
          <Trans i18nKey="reset" defaults="Reset" />
        </Button>
      ) : null}
      {isDirty ? (
        <Button
          variant="default"
          onClick={onSave}
          loading={isSaving}
          disabled={disabled || isSaving}
        >
          <Trans i18nKey="save" defaults="Save" />
          {saveBadge}
        </Button>
      ) : null}
      <ColorPicker
        value={value}
        onChange={onChange}
        disabled={disabled}
        aria-labelledby={labelledBy}
        aria-label={t("chooseColor", { defaultValue: "Choose color" })}
        hexInputLabel={t("hexColor", { defaultValue: "Hex color" })}
        areaLabel={t("colorPickerArea", {
          defaultValue: "Saturation and brightness",
        })}
        areaValueText={({ saturation, brightness }) =>
          t("colorPickerAreaValue", {
            defaultValue: "Saturation {saturation}%, brightness {brightness}%",
            saturation,
            brightness,
          })
        }
        hueLabel={t("colorPickerHue", { defaultValue: "Hue" })}
      />
    </fieldset>
  );
}
