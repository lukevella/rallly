"use client";

import { Checkbox } from "@rallly/ui/checkbox";
import { Label } from "@rallly/ui/label";
import React from "react";
import { Trans } from "@/i18n/client";

/** Whether canceling an event emails its attendees. */
export function NotifyCancellationField({
  checked,
  onCheckedChange,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = React.useId();
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={onCheckedChange} />
      <Label htmlFor={id} className="text-sm">
        <Trans
          i18nKey="notifyCancellation"
          defaults="Notify participants that the event is canceled"
        />
      </Label>
    </div>
  );
}
