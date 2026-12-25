"use client";

import { Checkbox } from "@rallly/ui/checkbox";
import { Label } from "@rallly/ui/label";
import React from "react";
import { Trans } from "@/i18n/client";

/** Whether the guests of the event see each other. */
export function GuestListField({
  checked,
  onCheckedChange,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = React.useId();
  const descriptionId = `${id}-description`;
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-describedby={descriptionId}
      />
      <div className="grid gap-1">
        <Label htmlFor={id} className="text-sm">
          <Trans i18nKey="showGuestList" defaults="Show guest list" />
        </Label>
        <p id={descriptionId} className="text-muted-foreground text-sm">
          {checked ? (
            <Trans
              i18nKey="showGuestListOn"
              defaults="Guests can see each other's names and email addresses."
            />
          ) : (
            <Trans
              i18nKey="showGuestListOff"
              defaults="Each guest gets their own invite and can't see who else is invited."
            />
          )}
        </p>
      </div>
    </div>
  );
}
