"use client";

import { Button } from "@rallly/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@rallly/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
import { Field, FieldLabel } from "@rallly/ui/field";
import { FormField, FormMessage } from "@rallly/ui/form";
import { RadioGroup, RadioGroupItem } from "@rallly/ui/radio-group";
import { Tabs, TabsList, TabsTrigger } from "@rallly/ui/tabs";
import { CalendarIcon, TableIcon } from "lucide-react";
import * as React from "react";
import { useFormContext } from "react-hook-form";
import { TimeZoneSelect } from "@/components/time-zone-picker/time-zone-select";
import { getCityFromTimezoneId } from "@/components/time-zone-picker/timezone-data";
import { convertWallTimes } from "@/features/poll/utils";
import { useUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";

import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";
import type { NewEventData } from "../types";
import MonthCalendar from "./month-calendar/month-calendar";
import type { DateTimeOption } from "./types";
import { hasMixedOptionTypes, isAllDay } from "./utils";
import WeekCalendar from "./week-calendar";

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
  const [isChanging, setIsChanging] = React.useState(false);
  const selectId = React.useId();
  const selectLabelId = React.useId();
  const sentenceId = React.useId();
  const changeButtonRef = React.useRef<HTMLButtonElement>(null);
  const restoreFocus = React.useRef(false);

  // Runs when floating ends too: "Set a time zone" unmounts with focus on it,
  // and the Change button that replaces it takes focus.
  React.useEffect(() => {
    if (isChanging) {
      document.getElementById(selectId)?.focus();
    } else if (restoreFocus.current && !floating) {
      restoreFocus.current = false;
      changeButtonRef.current?.focus();
    }
  }, [isChanging, selectId, floating]);

  const close = ({ returnFocus }: { returnFocus: boolean }) => {
    restoreFocus.current = returnFocus;
    setIsChanging(false);
  };

  if (floating) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b p-3 text-sm">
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
            restoreFocus.current = true;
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
      </div>
    );
  }

  if (isChanging) {
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: catches Escape and focus leaving the select inside
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b p-3 text-sm"
        // Captured because the combobox swallows Escape. An open list closes
        // first; Escape on the closed select dismisses it.
        onKeyDownCapture={(event) => {
          if (
            event.key === "Escape" &&
            event.target instanceof Element &&
            event.target.getAttribute("aria-expanded") !== "true"
          ) {
            close({ returnFocus: true });
          }
        }}
        onBlur={(event) => {
          const next = event.relatedTarget;
          if (
            next instanceof Element &&
            !event.currentTarget.contains(next) &&
            !next.closest("[data-slot=combobox-content]")
          ) {
            close({ returnFocus: false });
          }
        }}
      >
        <span id={selectLabelId} className="sr-only">
          <Trans i18nKey="timeZone" defaults="Time zone" />
        </span>
        <TimeZoneSelect
          id={selectId}
          aria-labelledby={selectLabelId}
          value={entryZone}
          onValueChange={(value) => {
            close({ returnFocus: true });
            onChange(value);
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b p-3 text-sm">
      <span id={sentenceId}>
        <Trans
          i18nKey="pollOptionsFormTimesAreIn"
          defaults="Times are in {city} time"
          values={{ city: getCityFromTimezoneId(entryZone) }}
        />
      </span>
      <Button
        ref={changeButtonRef}
        type="button"
        size="sm"
        aria-describedby={sentenceId}
        onClick={() => setIsChanging(true)}
      >
        <Trans i18nKey="pollOptionsFormChangeTimeZone" defaults="Change" />
      </Button>
    </div>
  );
}

function DisplayTimeZone({
  entryZone,
  pinned,
  onChange,
}: {
  entryZone: string;
  pinned: boolean;
  onChange: (pinned: boolean) => void;
}) {
  const labelId = React.useId();
  const viewerId = React.useId();
  const pinnedId = React.useId();
  // Base UI gives `id` to the hidden input, so the radio itself is named by
  // its label's id.
  const viewerLabelId = React.useId();
  const pinnedLabelId = React.useId();
  return (
    <div className="flex flex-col gap-2.5 border-t p-3 text-sm sm:flex-row sm:items-center sm:gap-4">
      <span id={labelId}>
        <Trans
          i18nKey="pollOptionsFormShowTimesIn"
          defaults="Show participants times in"
        />
      </span>
      <RadioGroup
        aria-labelledby={labelId}
        value={pinned ? "pinned" : "viewer"}
        onValueChange={(value) => onChange(value === "pinned")}
        className="flex flex-wrap gap-x-4 gap-y-2"
      >
        <Field orientation="horizontal" className="w-auto">
          <RadioGroupItem
            className="scroll-mb-28"
            value="viewer"
            id={viewerId}
            aria-labelledby={viewerLabelId}
          />
          <FieldLabel
            id={viewerLabelId}
            htmlFor={viewerId}
            className="font-normal"
          >
            <Trans
              i18nKey="pollOptionsFormTheirOwnTimeZone"
              defaults="Their own time zone"
            />
          </FieldLabel>
        </Field>
        <Field orientation="horizontal" className="w-auto">
          <RadioGroupItem
            className="scroll-mb-28"
            value="pinned"
            id={pinnedId}
            aria-labelledby={pinnedLabelId}
          />
          <FieldLabel
            id={pinnedLabelId}
            htmlFor={pinnedId}
            className="font-normal"
          >
            <Trans
              i18nKey="cityTime"
              defaults="{city} time"
              values={{ city: getCityFromTimezoneId(entryZone) }}
            />
          </FieldLabel>
        </Field>
      </RadioGroup>
    </div>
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
        Component: MonthCalendar,
      },
      {
        label: t("weekView", { defaultValue: "Week view" }),
        value: "week",
        Component: WeekCalendar,
      },
    ];
    return res;
  }, [t]);

  const watchView = watch("view");

  const selectedView = React.useMemo(
    () => views.find((view) => view.value === watchView) ?? views[0],
    [views, watchView],
  );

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

  const allDay = isAllDay(watchOptions);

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
                <Tabs value={field.value} onValueChange={field.onChange}>
                  <TabsList className="w-full">
                    <TabsTrigger className="grow" value="month">
                      <CalendarIcon className="mr-2 size-4" />
                      <Trans i18nKey="monthView" defaults="Month view" />
                    </TabsTrigger>
                    <TabsTrigger className="grow" value="week">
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
      {allDay ? null : (
        <EntryTimeZone
          floating={isFloating}
          hasVotes={hasVotes}
          entryZone={entryZone}
          onChange={changeEntryZone}
        />
      )}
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
      {allDay || isFloating ? null : (
        <DisplayTimeZone
          entryZone={entryZone}
          pinned={!!watchDisplayTimeZone}
          onChange={(pinned) => {
            if (pinned) {
              setValue("timeZone", entryZone);
            }
            setValue("displayTimeZone", pinned ? entryZone : null);
          }}
        />
      )}
      {children}
    </Card>
  );
};

export default React.memo(PollOptionsForm);
