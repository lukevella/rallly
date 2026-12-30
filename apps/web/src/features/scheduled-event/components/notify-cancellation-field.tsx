"use client";

import { Checkbox } from "@rallly/ui/checkbox";
import { Label } from "@rallly/ui/label";
import React from "react";
import { Trans } from "@/i18n/client";

/** Whether canceling an event emails its attendees. */
export function NotifyCancellationField({
  alwaysNotifiesGuests,
  checked,
  onCheckedChange,
}: {
  /** The event is in an Outlook calendar, which emails the guests itself. */
  alwaysNotifiesGuests: boolean;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = React.useId();
  const noteId = React.useId();
  const showNote = alwaysNotifiesGuests && !checked;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={onCheckedChange}
          aria-describedby={showNote ? noteId : undefined}
        />
        <Label htmlFor={id} className="text-sm">
          <Trans
            i18nKey="notifyCancellation"
            defaults="Notify participants that the event is canceled"
          />
        </Label>
      </div>
      {showNote ? (
        <p id={noteId} className="text-muted-foreground text-sm">
          <Trans
            i18nKey="notifyCancellationOutlook"
            defaults="Outlook will still email the guests it invited. Rallly can't turn this off."
          />
        </p>
      ) : null}
    </div>
  );
}
