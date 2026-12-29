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
import { CalendarColorDot } from "@/features/calendars/components/calendar-color-dot";
import type { CalendarAccount } from "@/features/calendars/types";

const NONE_VALUE = "none";

/** Picks one of the user's calendars, grouped by account, or none. */
export function CalendarSelect({
  accounts,
  value,
  onValueChange,
  noneLabel,
  disabled,
  align,
  className,
  "aria-label": ariaLabel,
}: {
  accounts: CalendarAccount[];
  /** Null for none. */
  value: string | null;
  onValueChange: (value: string | null) => void;
  noneLabel: React.ReactNode;
  disabled?: boolean;
  align?: React.ComponentProps<typeof SelectContent>["align"];
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <Select
      items={{
        [NONE_VALUE]: noneLabel,
        ...Object.fromEntries(
          accounts.flatMap((account) =>
            account.calendars.map((calendar) => [
              calendar.id,
              <CalendarLabel key={calendar.id} calendar={calendar} />,
            ]),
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
      <SelectContent align={align}>
        <SelectItem value={NONE_VALUE}>{noneLabel}</SelectItem>
        {accounts.map((account) => (
          <SelectGroup key={account.id}>
            <SelectLabel>{account.email}</SelectLabel>
            {account.calendars.map((calendar) => (
              <SelectItem key={calendar.id} value={calendar.id}>
                <CalendarLabel calendar={calendar} />
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

function CalendarLabel({
  calendar,
}: {
  calendar: { name: string; color: string | null };
}) {
  return (
    <span className="flex min-w-0 items-center gap-x-2.5">
      <CalendarColorDot color={calendar.color} />
      <span className="truncate">{calendar.name}</span>
    </span>
  );
}
