"use client";
import React from "react";
import { useRequiredContext } from "@/components/use-required-context";
import type {
  PollComment,
  PollDetails,
  PollParticipant,
} from "@/features/poll/types";
import { resolvePollViewTimeZone } from "@/features/poll/utils";
import { useUser } from "@/features/user/client";
import { useTranslation } from "@/i18n/client";
import { DateTimeProvider, useDateTimeConfig } from "@/lib/datetime/client";
import {
  DeviceTimeZoneSetter,
  useOptionalDeviceDateTime,
} from "@/lib/datetime/device";

type PollContextValue = {
  poll: PollDetails;
  participants: PollParticipant[];
  comments: PollComment[];
  /**
   * Responses the emailed link in the URL may edit, resolved on the server
   * from the same token the actions check.
   */
  linkedParticipantIds: string[];
  /** Which surface the page is: the host's admin page or the invite page. */
  viewerRole: "admin" | "participant";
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
  comments,
  linkedParticipantIds = [],
  viewerRole,
  children,
}: Omit<PollContextValue, "linkedParticipantIds"> & {
  linkedParticipantIds?: string[];
  children: React.ReactNode;
}) {
  const value = React.useMemo(
    () => ({ poll, participants, comments, linkedParticipantIds, viewerRole }),
    [poll, participants, comments, linkedParticipantIds, viewerRole],
  );

  return <PollContext.Provider value={value}>{children}</PollContext.Provider>;
}

export const usePoll = () => useRequiredContext(PollContext).poll;

/** The poll when a provider is mounted, for components shared with pages
 * that pass their data as props instead. */
export const usePollOrNull = () => React.useContext(PollContext)?.poll ?? null;

export const useRole = () => useRequiredContext(PollContext).viewerRole;

export const useComments = () => useRequiredContext(PollContext).comments;

export const useParticipants = () => {
  const { t } = useTranslation();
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

export const usePermissions = () => {
  const { poll, participants, linkedParticipantIds, viewerRole } =
    useRequiredContext(PollContext);
  const { user } = useUser();

  return {
    canAddNewParticipant: poll.status === "open",
    canEditParticipant: (participantId: string) => {
      if (poll.status !== "open") {
        return false;
      }

      if (viewerRole === "admin") {
        return true;
      }

      const participant = participants.find(
        (participant) => participant.id === participantId,
      );

      if (!participant) {
        return false;
      }

      return (
        (!!user && participant.userId === user.id) ||
        linkedParticipantIds.includes(participantId)
      );
    },
  };
};

type PollTimeZoneValue = {
  /** The organizer chose the zone every viewer starts in. */
  pinned: boolean;
  /** Stored wall times, shown as they are: no zone to pick. */
  floating: boolean;
  /** The viewer's own zone, whatever zone the poll's times show in. */
  viewerTimeZone: string | undefined;
  setTimeZone: (timeZone: string) => void;
};

const PollTimeZoneContext = React.createContext<PollTimeZoneValue | null>(null);

PollTimeZoneContext.displayName = "PollTimeZoneProvider";

/**
 * Shows the poll's times in the zone it resolves to: UTC for floating wall
 * times, the pinned zone when the organizer set one, otherwise the viewer's.
 * A zone picked on a pinned poll stays with this view and never reaches the
 * device's override cookie, so it can't leak into other polls. Pickers
 * inside, the device's own included, change the zone through it.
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
  const { locale, timeZone: viewerTimeZone } = useDateTimeConfig();
  const device = useOptionalDeviceDateTime();
  const [pick, setPick] = React.useState<string>();

  const view = resolvePollViewTimeZone({
    floating,
    displayTimeZone,
    // Empty until the browser zone is known; the nested provider then
    // falls back to its parent's zone.
    viewerTimeZone: viewerTimeZone ?? "",
  });
  const keepsOwnZone = view.pinned || !device;
  const setTimeZone = keepsOwnZone ? setPick : device.setTimeZone;
  const timeZone = view.floating ? view.timeZone : (pick ?? view.timeZone);

  const value = React.useMemo(
    () => ({
      pinned: view.pinned,
      floating: view.floating,
      viewerTimeZone,
      setTimeZone,
    }),
    [view.pinned, view.floating, viewerTimeZone, setTimeZone],
  );

  return (
    <PollTimeZoneContext.Provider value={value}>
      <DeviceTimeZoneSetter setTimeZone={setTimeZone}>
        <DateTimeProvider locale={locale} timeZone={timeZone}>
          {children}
        </DateTimeProvider>
      </DeviceTimeZoneSetter>
    </PollTimeZoneContext.Provider>
  );
}

export const usePollTimeZone = () => useRequiredContext(PollTimeZoneContext);

/**
 * The zone EventDate and its kin take for this poll's times: null when they
 * float, otherwise the zone they show in.
 */
export function usePollEventTimeZone() {
  const poll = usePoll();
  const { timeZone } = useDateTimeConfig();
  return poll.floating ? null : (timeZone ?? "UTC");
}
