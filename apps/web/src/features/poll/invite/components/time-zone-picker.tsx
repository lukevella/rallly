"use client";

import { cn } from "@rallly/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHiddenClose,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
import { ChevronDownIcon } from "lucide-react";
import dynamic from "next/dynamic";
import * as React from "react";
import { Spinner } from "@/components/spinner";
import { getCityFromTimezoneId } from "@/components/time-zone-picker/timezone-data";
import { usePollTimeZone } from "@/features/poll/client";
import { Trans, useTranslation } from "@/i18n/client";
import { normalizeLegacyIanaId } from "@/lib/datetime/iana-id";

const loadTimeZoneList = () =>
  import("./time-zone-list").then((mod) => mod.TimeZoneList);

const TimeZoneList = dynamic(loadTimeZoneList, {
  ssr: false,
  loading: () => (
    <div className="flex h-40 items-center justify-center">
      <Spinner />
    </div>
  ),
});

/**
 * A zone as its city; tapping it opens a searchable list (the curated
 * shortlist until the viewer types, then every zone matching the query by any
 * spelling of its city). `onSelect` gets the zone's canonical id.
 */
export function TimeZonePickerButton({
  ref,
  timeZone,
  onSelect,
  className,
  children,
  triggerLabel,
}: {
  ref?: React.Ref<HTMLButtonElement>;
  timeZone: string;
  onSelect: (timeZone: string) => void;
  className?: string;
  /** The trigger's text, in place of the city. */
  children?: React.ReactNode;
  /** The trigger's accessible name, when `children` changes what it shows. */
  triggerLabel?: string;
}) {
  const { t } = useTranslation("invite");
  const dialog = useDialog();
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const city = getCityFromTimezoneId(timeZone);

  return (
    <>
      <button
        ref={(node) => {
          triggerRef.current = node;
          if (typeof ref === "function") {
            ref(node);
          } else if (ref) {
            ref.current = node;
          }
        }}
        type="button"
        className={cn(
          "inline-flex items-center gap-1 text-left underline decoration-muted-foreground/60 decoration-dotted underline-offset-4 hover:decoration-foreground",
          className,
        )}
        // Fetched ahead of the click, so the list is there when the dialog opens.
        onPointerEnter={loadTimeZoneList}
        onFocus={loadTimeZoneList}
        onClick={() => dialog.trigger()}
        aria-label={
          triggerLabel ??
          t("changeTimeZoneFrom", {
            defaultValue: "Time zone: {city}. Change time zone",
            city,
          })
        }
      >
        {children ?? city}
        <ChevronDownIcon
          aria-hidden="true"
          className="size-3.5 text-muted-foreground"
        />
      </button>
      <Dialog {...dialog.dialogProps}>
        <DialogContent
          finalFocus={() => triggerRef.current}
          size="md"
          showCloseButton={false}
          className="*:data-[slot=dialog-scroller]:p-0"
        >
          <DialogTitle className="sr-only">
            <Trans ns="invite" i18nKey="timeZone" defaults="Time zone" />
          </DialogTitle>
          <DialogDescription className="sr-only">
            <Trans
              ns="invite"
              i18nKey="timeZoneSettingDescription"
              defaults="Dates and times are shown in this time zone."
            />
          </DialogDescription>
          <TimeZoneList
            timeZone={timeZone}
            onSelect={(id) => {
              onSelect(normalizeLegacyIanaId(id));
              dialog.dismiss();
            }}
          />
          <DialogHiddenClose />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The poll's viewing zone with the picker to change it. */
export function TimeZonePicker({
  className,
  children,
  triggerLabel,
  onChange,
}: {
  className?: string;
  /** The trigger's text, in place of the city. */
  children?: React.ReactNode;
  /** The trigger's accessible name, when `children` changes what it shows. */
  triggerLabel?: string;
  onChange?: (timeZone: string) => void;
}) {
  // On a pinned poll the pick stays with this poll; otherwise it becomes the
  // device's zone.
  const { timeZone, setTimeZone } = usePollTimeZone();

  if (!timeZone) {
    return null;
  }

  return (
    <TimeZonePickerButton
      timeZone={timeZone}
      className={className}
      triggerLabel={triggerLabel}
      onSelect={(id) => {
        setTimeZone(id);
        onChange?.(id);
      }}
    >
      {children}
    </TimeZonePickerButton>
  );
}
