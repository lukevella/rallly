"use client";

import { Button } from "@rallly/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@rallly/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
import { FormField, FormMessage } from "@rallly/ui/form";
import { Tabs, TabsList, TabsTrigger } from "@rallly/ui/tabs";
import { CalendarIcon, GlobeIcon, TableIcon } from "lucide-react";
import * as React from "react";
import { useFormContext } from "react-hook-form";
import { getCityFromTimezoneId } from "@/components/time-zone-picker/timezone-data";
import { TimeZonePickerButton } from "@/features/poll/invite/components/time-zone-picker";
import { convertWallTimes } from "@/features/poll/utils";
import { useUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";

import { useDateTimeConfig } from "@/lib/datetime/client";
import { useHydrated } from "@/lib/datetime/use-hydrated";
import { wallTimeToInstant } from "@/lib/datetime/wall-time";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
import type { NewEventData } from "../types";
import { BusyMonthCalendar } from "./busy-month-calendar";
import { BusyWeekCalendar } from "./busy-week-calendar";
import type { DateTimeOption, TimeOption } from "./types";
import { hasMixedOptionTypes, isPickingAllDay, middayOf } from "./utils";

function EntryTimeZone({
  floating,
  hasVotes,
  entryZone,
  onChange,
}: {
  floating: boolean;
  hasVotes: boolean;
  entryZone: string;
  onChange: (timeZone: string) => void;
}) {
  const { t } = useTranslation();
  const pickerRef = React.useRef<HTMLButtonElement>(null);
  const focusPicker = React.useRef(false);
  // The default zone is the device's, which the server can't know.
  const hydrated = useHydrated();

  // "Set a time zone" unmounts with focus on it; the picker that replaces it
  // takes focus.
  React.useEffect(() => {
    if (!floating && focusPicker.current) {
      focusPicker.current = false;
      pickerRef.current?.focus();
    }
  }, [floating]);

  if (floating) {
    return (
      <CardFooter className="min-h-14 flex-wrap gap-x-3 gap-y-2 text-sm">
        <span>
          <Trans
            i18nKey="pollOptionsFormFloating"
            defaults="Times aren't converted to your time zone"
          />
        </span>
        <Button
          type="button"
          size="sm"
          disabled={hasVotes}
          onClick={() => {
            focusPicker.current = true;
            onChange(entryZone);
          }}
        >
          <Trans
            i18nKey="pollOptionsFormSetTimeZone"
            defaults="Set a time zone"
          />
        </Button>
        {hasVotes ? (
          <span className="text-muted-foreground">
            <Trans
              i18nKey="pollOptionsFormSetTimeZoneDisabledHelp"
              defaults="A time zone can't be set after votes have been cast."
            />
          </span>
        ) : null}
      </CardFooter>
    );
  }

  if (!hydrated) {
    return <CardFooter className="min-h-14" />;
  }

  const city = getCityFromTimezoneId(entryZone);

  return (
    <CardFooter className="min-h-14 justify-end gap-x-1.5 text-sm">
      <GlobeIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
      <TimeZonePickerButton
        ref={pickerRef}
        timeZone={entryZone}
        onSelect={onChange}
        triggerLabel={t("screenReaderChangeTimeZone", {
          defaultValue: "{city} time. Change time zone",
          city,
        })}
      >
        <Trans
          i18nKey="pollOptionsFormEntryTimeZone"
          defaults="{city} time"
          values={{ city }}
        />
      </TimeZonePickerButton>
    </CardFooter>
  );
}

const PollOptionsForm = ({
  children,
  floating = false,
  hasVotes = false,
}: React.PropsWithChildren<{
  /** A legacy poll whose times carry no zone. */
  floating?: boolean;
  hasVotes?: boolean;
}>) => {
  const { t } = useTranslation();
  const form = useFormContext<NewEventData>();

  const { watch, setValue, getValues, formState } = form;
  const { user } = useUser();
  const defaultTimeZone = user?.timeZone || getBrowserTimeZone();

  const views = React.useMemo(() => {
    const res = [
      {
        label: t("monthView", { defaultValue: "Month view" }),
        value: "month",
        Component: BusyMonthCalendar,
      },
      {
        label: t("weekView", { defaultValue: "Week view" }),
        value: "week",
        Component: BusyWeekCalendar,
      },
    ];
    return res;
  }, [t]);

  const watchView = watch("view");

  const selectedView = React.useMemo(
    () => views.find((view) => view.value === watchView) ?? views[0],
    [views, watchView],
  );

  // Where the week view opens after a jump from the month view.
  const [scrollToTime, setScrollToTime] = React.useState<string>();
  const weekTabRef = React.useRef<HTMLButtonElement>(null);

  const { timeZone: configTimeZone } = useDateTimeConfig();
  const viewerTimeZone = configTimeZone ?? getBrowserTimeZone();

  const showInWeekView = (option: TimeOption) => {
    setScrollToTime(option.start);
    // The week view reads the date in the viewer's zone, not the browser's.
    setValue(
      "navigationDate",
      wallTimeToInstant(
        middayOf(option.start.slice(0, 10)),
        viewerTimeZone,
      ).toISOString(),
    );
    setValue("view", "week");
    // The marker that was clicked goes away with the month view.
    weekTabRef.current?.focus();
  };

  const watchOptions = watch("options", []);
  const watchDuration = watch("duration");
  const watchTimeZone = watch("timeZone");
  const watchDisplayTimeZone = watch("displayTimeZone");
  // A floating poll stays floating until the organizer gives it a zone.
  const isFloating = floating && !watchTimeZone;
  const entryZone = watchTimeZone || defaultTimeZone;

  const changeEntryZone = (timeZone: string) => {
    // Converting keeps every option at the same instant, so votes stay put.
    // A floating poll's wall times have no instant to keep: they are read in
    // the new zone instead.
    if (!floating) {
      setValue(
        "options",
        convertWallTimes({
          options: getValues("options"),
          fromZone: entryZone,
          toZone: timeZone,
        }),
      );
    }
    setValue("timeZone", timeZone);
    if (watchDisplayTimeZone) {
      setValue("displayTimeZone", timeZone);
    }
  };

  const dateOrTimeRangeDialog = useDialog();
  // A change that would mix date and time options waits here until the user
  // picks a kind, so the form never holds a mixed list. Dismissing the dialog
  // discards the change.
  const [pendingMixedOptions, setPendingMixedOptions] = React.useState<
    DateTimeOption[]
  >([]);

  const allDay = isPickingAllDay({
    options: watchOptions,
    duration: watchDuration,
  });

  const watchNavigationDate = watch("navigationDate");
  const navigationDate = new Date(watchNavigationDate ?? Date.now());

  return (
    <Card className="*:[--card:inherit]">
      <CardHeader className="border-card-border border-b">
        <div className="flex flex-col justify-between gap-4 sm:flex-row">
          <div>
            <CardTitle>
              <Trans i18nKey="calendar">Calendar</Trans>
            </CardTitle>
            <CardDescription>
              <Trans
                i18nKey="selectPotentialDates"
                defaults="Select potential dates or times for your event"
              >
                Select potential dates or times for your event
              </Trans>
            </CardDescription>
          </div>
          <div>
            <FormField
              control={form.control}
              name="view"
              render={({ field }) => (
                <Tabs
                  value={field.value}
                  onValueChange={(view) => {
                    // Not for "week": focusing its tab selects it again.
                    if (view === "month") {
                      setScrollToTime(undefined);
                    }
                    field.onChange(view);
                  }}
                >
                  <TabsList className="w-full">
                    <TabsTrigger className="grow" value="month">
                      <CalendarIcon className="mr-2 size-4" />
                      <Trans i18nKey="monthView" defaults="Month view" />
                    </TabsTrigger>
                    <TabsTrigger ref={weekTabRef} className="grow" value="week">
                      <TableIcon className="mr-2 size-4" />
                      <Trans i18nKey="weekView" defaults="Week view" />
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              )}
            />
          </div>
        </div>
      </CardHeader>
      <Dialog {...dateOrTimeRangeDialog.dialogProps}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="mixedOptionsTitle" defaults="Wait a minute… 🤔" />
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm">
            <Trans
              i18nKey="mixedOptionsDescription"
              defaults="You can't have both time and date options in the same poll. Which would you like to keep?"
            />
          </p>
          <DialogFooter>
            <Button
              onClick={() => {
                setValue(
                  "options",
                  pendingMixedOptions.filter(
                    (option) => option.type === "date",
                  ),
                );
                setValue("timeZone", "");
                dateOrTimeRangeDialog.dismiss();
              }}
            >
              <Trans
                i18nKey="mixedOptionsKeepDates"
                defaults="Keep date options"
              />
            </Button>
            <Button
              onClick={() => {
                setValue(
                  "options",
                  pendingMixedOptions.filter(
                    (option) => option.type === "timeSlot",
                  ),
                );
                if (!watchTimeZone) {
                  setValue("timeZone", defaultTimeZone);
                }
                dateOrTimeRangeDialog.dismiss();
              }}
              variant="primary"
            >
              <Trans
                i18nKey="mixedOptionsKeepTimes"
                defaults="Keep time options"
              />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div>
        <FormField
          control={form.control}
          name="options"
          rules={{
            validate: (options) => {
              if (options.length === 0) {
                return t("calendarHelp", {
                  defaultValue:
                    "You can't create a poll without any options. Add at least one option to continue.",
                });
              }
              // A draft restored from storage can be mixed without passing
              // through the calendar's onChange, which opens the dialog
              if (hasMixedOptionTypes(options)) {
                return t("mixedOptionsError", {
                  defaultValue:
                    "A poll can't have both date and time options. Remove one kind to continue.",
                });
              }
              return true;
            },
          }}
          render={({ field }) => (
            <div>
              <selectedView.Component
                options={field.value}
                date={navigationDate}
                onNavigate={(date) => {
                  setValue("navigationDate", date.toISOString());
                }}
                onChange={(options) => {
                  if (hasMixedOptionTypes(options)) {
                    setPendingMixedOptions(options);
                    dateOrTimeRangeDialog.trigger();
                    return;
                  }
                  field.onChange(options);
                }}
                duration={watchDuration}
                scrollToTime={scrollToTime}
                onShowInWeekView={showInWeekView}
                timeZone={isFloating ? undefined : entryZone}
                onChangeDuration={(duration) => {
                  setValue("duration", duration);
                }}
              />
              {formState.errors.options ? (
                <div className="border-t p-3 text-center text-destructive">
                  <FormMessage />
                </div>
              ) : null}
            </div>
          )}
        />
      </div>
      {allDay ? null : (
        <EntryTimeZone
          floating={isFloating}
          hasVotes={hasVotes}
          entryZone={entryZone}
          onChange={changeEntryZone}
        />
      )}
      {children}
    </Card>
  );
};

export default React.memo(PollOptionsForm);
