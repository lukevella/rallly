import * as z from "zod";
import { normalizeTimeZone } from "@/lib/datetime/utils";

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
