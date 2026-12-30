import * as z from "zod";
import { timeZoneSchema } from "@/lib/datetime/schema";
import { BUSY_TIMES_MAX_DAYS } from "./constants";

export const busyTimesQuerySchema = z
  .object({
    start: z.date(),
    end: z.date(),
    timeZone: timeZoneSchema,
    /** Whether to read what the user is busy with, where Rallly may. */
    withEvents: z.boolean().default(false),
  })
  .refine(({ start, end }) => start < end, {
    message: "The end must be after the start",
  })
  .refine(
    ({ start, end }) =>
      end.getTime() - start.getTime() <=
      BUSY_TIMES_MAX_DAYS * 24 * 60 * 60 * 1000,
    { message: `The period can't exceed ${BUSY_TIMES_MAX_DAYS} days` },
  );
