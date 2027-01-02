import type { Conferencing } from "@/features/conferencing/schema";
import type { ScheduledEventStatus } from "@/features/scheduled-event/schema";
import type { DateInput } from "@/lib/datetime/types";

export type EventRow = {
  id: string;
  title: string;
  status: ScheduledEventStatus;
  start: DateInput;
  end: DateInput;
  allDay: boolean;
  timeZone: string | null;
  conferencing: Conferencing | null;
  attendeeCount: number;
  /** Null while nobody is assigned to the event. */
  createdBy: { id: string; name: string; image?: string } | null;
};

/** An event as its poll's page lists it. */
export type PollEvent = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  timeZone: string | null;
  /** Null while nobody is assigned to the event. */
  userId: string | null;
  /** By the viewer's clock. An event in progress is still upcoming. */
  phase: "upcoming" | "past" | "canceled";
  isThisYear: boolean;
};
