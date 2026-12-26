"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import type React from "react";
import type { CalendarAccount } from "@/features/calendars/types";

const NONE_VALUE = "none";

/** Picks one of the user's calendars, grouped by account, or none. */
export function CalendarSelect({
  accounts,
  value,
  onValueChange,
  noneLabel,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  accounts: CalendarAccount[];
  /** Null for none. */
  value: string | null;
  onValueChange: (value: string | null) => void;
  noneLabel: React.ReactNode;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <Select
      items={{
        [NONE_VALUE]: noneLabel,
        ...Object.fromEntries(
          accounts.flatMap((account) =>
            account.calendars.map((calendar) => [calendar.id, calendar.name]),
          ),
        ),
      }}
      value={value ?? NONE_VALUE}
      onValueChange={(nextValue) => {
        if (nextValue) {
          onValueChange(nextValue === NONE_VALUE ? null : nextValue);
        }
      }}
      disabled={disabled}
    >
      <SelectTrigger className={className} aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE_VALUE}>{noneLabel}</SelectItem>
        {accounts.map((account) => (
          <SelectGroup key={account.id}>
            <SelectLabel>{account.email}</SelectLabel>
            {account.calendars.map((calendar) => (
              <SelectItem key={calendar.id} value={calendar.id}>
                {calendar.name}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
