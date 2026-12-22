"use client";

import { toast } from "@rallly/ui/sonner";
import React from "react";
import { ColorPickerWithSaveButton } from "@/components/color-picker-with-save-button";
import { useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { updateBrandingSettingsAction } from "../actions";

export function PrimaryColorField({
  field,
  defaultValue,
  disabled = false,
  "aria-labelledby": labelledBy,
}: {
  field: "primaryColor" | "primaryColorDark";
  defaultValue: string;
  disabled?: boolean;
  "aria-labelledby"?: string;
}) {
  const { t } = useTranslation();
  const updateBranding = useSafeAction(updateBrandingSettingsAction);
  const [color, setColor] = React.useState(defaultValue);
  const isDirty = color.toLowerCase() !== defaultValue.toLowerCase();

  const handleSave = async () => {
    try {
      await updateBranding.executeOrThrow(
        field === "primaryColor"
          ? { primaryColor: color }
          : { primaryColorDark: color },
      );
    } catch {
      // useSafeAction reports the error
      return;
    }
    toast.success(t("saved", { defaultValue: "Saved" }));
  };

  return (
    <ColorPickerWithSaveButton
      value={color}
      onChange={setColor}
      disabled={disabled}
      isDirty={isDirty}
      isSaving={updateBranding.isPending}
      onSave={handleSave}
      aria-labelledby={labelledBy}
    />
  );
}
