import * as z from "zod";
import { normalizeTimeZone } from "@/lib/datetime/utils";
import { isWallTime } from "@/lib/datetime/wall-time";

// A falsy poll timeZone means "floating". Clients historically sent "" for
// floating time polls; normalize it to null at the boundary so it can never
// be persisted. undefined must pass through untouched: in `modify` it means
// "leave the current value unchanged".
//
// Not `timezoneSchema`: that one rejects non-geographic zones, and the web
// client falls back to "UTC" when the browser's zone can't be detected. The
// value is validated but kept as sent, so an unchanged zone never reads as an
// edit against the spelling already stored.
export const timeZoneInput = z
  .string()
  .transform((value, ctx) => {
    if (!value) {
      return null;
    }
    if (!normalizeTimeZone(value)) {
      ctx.issues.push({
        code: "custom",
        message: "Must be a valid IANA timezone",
        input: value,
      });
      return z.NEVER;
    }
    return value;
  })
  .nullish();

const wallTimeMessage = "Must be YYYY-MM-DD or YYYY-MM-DDTHH:mm[:ss]";

// An unreadable option date would otherwise reach Prisma as an Invalid Date
// and fail the request with a 500 instead of a 400.
export const wallTimeInput = z.string().refine(isWallTime, wallTimeMessage);

// An option added in `modify`: a date, or a time slot as "start/end".
export const encodedOptionInput = z.string().refine((value) => {
  const [start, end, ...rest] = value.split("/");
  return (
    rest.length === 0 &&
    isWallTime(start) &&
    (end === undefined || isWallTime(end))
  );
}, wallTimeMessage);
