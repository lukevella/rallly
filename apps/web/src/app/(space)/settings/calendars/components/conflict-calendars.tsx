"use client";

import { Button } from "@rallly/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { ChevronDownIcon, XIcon } from "lucide-react";
import React from "react";
import {
  PageSection,
  PageSectionContent,
  PageSectionDescription,
  PageSectionHeader,
  PageSectionTitle,
} from "@/components/page-layout";
import { StackedList, StackedListItem } from "@/components/stacked-list";
import { setCalendarSelectionAction } from "@/features/calendars/actions";
import { CalendarColorDot } from "@/features/calendars/components/calendar-color-dot";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

/** Picks the calendars to check for conflicts, and lists the picked ones. */
export function ConflictCalendars({
  accounts,
}: {
  accounts: {
    id: string;
    email: string;
    calendars: {
      id: string;
      name: string;
      color: string | null;
      isSelected: boolean;
    }[];
  }[];
}) {
  const { t } = useTranslation();
  const { executeOrThrow } = useSafeAction(setCalendarSelectionAction);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  const savedIds = accounts.flatMap((account) =>
    account.calendars.flatMap((calendar) =>
      calendar.isSelected ? [calendar.id] : [],
    ),
  );
  // Goes back to the saved calendars if the action fails.
  const [selectedIds, setSelected] = React.useOptimistic(
    savedIds,
    (
      ids: string[],
      { id, isSelected }: { id: string; isSelected: boolean },
    ) => {
      const others = ids.filter((other) => other !== id);
      return isSelected ? [...others, id] : others;
    },
  );

  // The list shows the change, so only a failure gets a toast.
  const select = (id: string, isSelected: boolean) => {
    React.startTransition(async () => {
      setSelected({ id, isSelected });
      try {
        await executeOrThrow({ calendarId: id, isSelected });
      } catch {
        // useSafeAction reports the error
      }
    });
  };

  const selectedCalendars = accounts.flatMap((account) =>
    account.calendars
      .filter((calendar) => selectedIds.includes(calendar.id))
      .map((calendar) => ({ ...calendar, email: account.email })),
  );

  return (
    <PageSection variant="card">
      <PageSectionHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <PageSectionTitle>
            <Trans i18nKey="conflictCalendars" defaults="Check for conflicts" />
          </PageSectionTitle>
          <PageSectionDescription>
            <Trans
              i18nKey="conflictCalendarsDescription"
              defaults="Select the calendars that show when you are busy"
            />
          </PageSectionDescription>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                ref={triggerRef}
                className="w-full justify-between sm:w-auto"
              />
            }
          >
            <Trans
              i18nKey="conflictCalendarsSelected"
              defaults="{count, plural, =0 {Select calendars} one {# calendar selected} other {# calendars selected}}"
              values={{ count: selectedCalendars.length }}
            />
            <ChevronDownIcon data-icon="inline-end" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-h-(--available-height) min-w-(--anchor-width) max-w-80 overflow-y-auto"
          >
            {accounts.map((account) => (
              <DropdownMenuGroup key={account.id} aria-label={account.email}>
                <DropdownMenuLabel className="truncate">
                  {account.email}
                </DropdownMenuLabel>
                {account.calendars.map((calendar) => (
                  <DropdownMenuCheckboxItem
                    key={calendar.id}
                    checked={selectedIds.includes(calendar.id)}
                    onCheckedChange={(checked) => select(calendar.id, checked)}
                  >
                    <CalendarColorDot color={calendar.color} />
                    <span className="truncate">{calendar.name}</span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </PageSectionHeader>
      {selectedCalendars.length > 0 ? (
        <PageSectionContent>
          <StackedList variant="plain">
            {selectedCalendars.map((calendar) => (
              <StackedListItem
                key={calendar.id}
                className="gap-x-4 py-2 first:pt-0 last:pb-0"
              >
                <CalendarColorDot color={calendar.color} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{calendar.name}</p>
                  {/* A main calendar is named after its account. */}
                  {calendar.name !== calendar.email ? (
                    <p className="truncate text-muted-foreground text-sm">
                      {calendar.email}
                    </p>
                  ) : null}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("conflictCalendarRemove", {
                    defaultValue: "Stop checking {name}",
                    name: calendar.name,
                  })}
                  onClick={() => {
                    // This button goes away, so focus needs a new home.
                    triggerRef.current?.focus();
                    select(calendar.id, false);
                  }}
                >
                  <XIcon className="text-muted-foreground" />
                </Button>
              </StackedListItem>
            ))}
          </StackedList>
        </PageSectionContent>
      ) : null}
    </PageSection>
  );
}
