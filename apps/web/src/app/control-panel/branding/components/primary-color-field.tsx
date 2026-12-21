"use client";

import { parseColor } from "@rallly/ui/color-picker";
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
  const updateBranding = useSafeAction(updateBrandingSettingsAction, {
    onSuccess: () => {
      toast.success(t("saved", { defaultValue: "Saved" }));
    },
  });
  const [color, setColor] = React.useState(() => parseColor(defaultValue));
  const hexColor = color.toString("hex");
  const isDirty = hexColor.toLowerCase() !== defaultValue.toLowerCase();

  const handleSave = () => {
    updateBranding.execute(
      field === "primaryColor"
        ? { primaryColor: hexColor }
        : { primaryColorDark: hexColor },
    );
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
