import * as z from "zod";

export const statusSchema = z.enum([
  "upcoming",
  "unconfirmed",
  "past",
  "canceled",
]);

export type Status = z.infer<typeof statusSchema>;

export const scheduledEventStatusSchema = z.enum([
  "confirmed",
  "unconfirmed",
  "canceled",
]);

export type ScheduledEventStatus = z.infer<typeof scheduledEventStatusSchema>;

export const assignScheduledEventSchema = z.object({
  eventId: z.string(),
  /** The member who becomes the host. */
  userId: z.string(),
  /** The host the user saw, null for nobody. Refused if it changed since. */
  currentUserId: z.string().nullable(),
});

export const cancelScheduledEventSchema = z.object({
  eventId: z.string(),
});
