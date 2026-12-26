"use client";
import React from "react";
import { useRequiredContext } from "@/components/use-required-context";
import type { PollDetails, PollParticipant } from "@/features/poll/types";
import { resolvePollViewTimeZone } from "@/features/poll/utils";
import { useTranslation } from "@/i18n/client";
import { DateTimeProvider, useDateTimeConfig } from "@/lib/datetime/client";
import {
  DeviceTimeZoneSetter,
  useOptionalDeviceDateTime,
} from "@/lib/datetime/device";

type PollContextValue = {
  poll: PollDetails;
  participants: PollParticipant[];
};

const PollContext = React.createContext<PollContextValue | null>(null);

PollContext.displayName = "PollProvider";

/**
 * Serves the poll a page loaded on the server. Writes go through server
 * actions followed by router.refresh(), which re-renders the page with new
 * props; nothing here is patched on the client.
 */
export function PollProvider({
  poll,
  participants,
  children,
}: PollContextValue & { children: React.ReactNode }) {
  const value = React.useMemo(
    () => ({ poll, participants }),
    [poll, participants],
  );

  return <PollContext.Provider value={value}>{children}</PollContext.Provider>;
}

export const usePoll = () => useRequiredContext(PollContext).poll;

export const useParticipants = () => {
  const { t } = useTranslation("invite");
  const { participants: rawParticipants } = useRequiredContext(PollContext);

  const participants = React.useMemo(() => {
    return rawParticipants.map((participant, index) => {
      if (!participant.hidden) {
        return participant;
      }

      return {
        ...participant,
        name: t("hiddenParticipantName", {
          defaultValue: "Participant #{number}",
          number: rawParticipants.length - index,
        }),
      };
    });
  }, [rawParticipants, t]);

  return { participants };
};

type PollTimeZoneValue = {
  /**
   * The zone the poll's times show in: UTC for floating wall times, the
   * pinned zone or the viewer's pick, otherwise the viewer's own. Undefined
   * until the viewer's zone is known.
   */
  timeZone: string | undefined;
  /** The organizer chose the zone every viewer starts in. */
  pinned: boolean;
  /** Stored wall times, shown as they are: no zone to pick. */
  floating: boolean;
  /** The viewer's own zone, which real instants are shown in. */
  viewerTimeZone: string | undefined;
  setTimeZone: (timeZone: string) => void;
};

const PollTimeZoneContext = React.createContext<PollTimeZoneValue | null>(null);

PollTimeZoneContext.displayName = "PollTimeZoneProvider";

/**
 * Resolves the zone the poll's times show in, without changing the zone
 * anything else renders in: timestamps such as when a response or comment
 * was made stay in the viewer's zone. Poll times opt in, through
 * `usePollTimeZone().timeZone` or by rendering inside `PollTimesScope`.
 *
 * A zone picked on a pinned poll stays with this view and never reaches the
 * device's override cookie, so it can't leak into other polls; on any other
 * poll it becomes the device's zone, as before.
 */
export function PollTimeZoneProvider({
  floating,
  displayTimeZone,
  children,
}: {
  floating: boolean;
  displayTimeZone: string | null;
  children: React.ReactNode;
}) {
  const { timeZone: viewerTimeZone } = useDateTimeConfig();
  const device = useOptionalDeviceDateTime();
  const [pick, setPick] = React.useState<string>();

  const view = resolvePollViewTimeZone({
    floating,
    displayTimeZone,
    viewerTimeZone: viewerTimeZone ?? "",
  });
  const keepsOwnZone = view.pinned || !device;
  const setTimeZone = keepsOwnZone ? setPick : device.setTimeZone;
  // A pick only counts while it's this view's own: once the poll is no longer
  // pinned, the device's zone takes over.
  const ownPick = keepsOwnZone ? pick : undefined;
  const timeZone =
    (view.floating ? view.timeZone : (ownPick ?? view.timeZone)) || undefined;

  const value = React.useMemo(
    () => ({
      timeZone,
      pinned: view.pinned,
      floating: view.floating,
      viewerTimeZone,
      setTimeZone,
    }),
    [timeZone, view.pinned, view.floating, viewerTimeZone, setTimeZone],
  );

  return (
    <PollTimeZoneContext.Provider value={value}>
      {children}
    </PollTimeZoneContext.Provider>
  );
}

export const usePollTimeZone = () => useRequiredContext(PollTimeZoneContext);

/**
 * Shows the poll's times in the poll's zone: wrap only what renders poll
 * options or the scheduled date, never timestamps of when something
 * happened. Pickers inside, the device's own included, change the poll's
 * zone.
 */
export function PollTimesScope({ children }: { children: React.ReactNode }) {
  const { locale } = useDateTimeConfig();
  const { timeZone, setTimeZone } = usePollTimeZone();
  return (
    <DeviceTimeZoneSetter setTimeZone={setTimeZone}>
      <DateTimeProvider locale={locale} timeZone={timeZone}>
        {children}
      </DateTimeProvider>
    </DeviceTimeZoneSetter>
  );
}

/**
 * The zone EventDate and its kin take for this poll's times: null when they
 * float, otherwise the poll's zone. Only meaningful inside `PollTimesScope`,
 * where those components read that zone.
 */
export function usePollEventTimeZone() {
  const { floating, timeZone } = usePollTimeZone();
  return floating ? null : (timeZone ?? "UTC");
}
