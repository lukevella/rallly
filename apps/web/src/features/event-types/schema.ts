import * as z from "zod";
import { locationSchema } from "@/lib/location";

export const eventTypeInputSchema = z.object({
  name: z.string().min(1).max(255),
  duration: z.number().int().positive(),
  capacity: z.number().int().positive().nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  location: locationSchema.nullable().optional(),
});

export type EventTypeInput = z.infer<typeof eventTypeInputSchema>;

export const updateEventTypeInputSchema = eventTypeInputSchema.extend({
  id: z.string(),
});

export const assignEventTypeSchema = z.object({
  id: z.string(),
  /** The member who becomes the host. */
  userId: z.string(),
  /** The host the user saw, null for nobody. Refused if it changed since. */
  currentUserId: z.string().nullable(),
});

export type UpdateEventTypeInput = z.infer<typeof updateEventTypeInputSchema>;
