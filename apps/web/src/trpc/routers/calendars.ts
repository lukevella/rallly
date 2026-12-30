import { getBusyTimes } from "@/features/calendars/busy-times/data";
import { busyTimesQuerySchema } from "@/features/calendars/busy-times/schema";
import { createRateLimitMiddleware } from "../rate-limit";
import { privateProcedure, router } from "../trpc";

export const calendars = router({
  // Every call asks the calendar provider, so it is limited.
  busyTimes: privateProcedure
    .use(createRateLimitMiddleware("calendar_busy_times", 60, "1 m"))
    .input(busyTimesQuerySchema)
    .query(({ ctx, input }) =>
      getBusyTimes({
        userId: ctx.user.id,
        email: ctx.user.email,
        start: input.start,
        end: input.end,
        timeZone: input.timeZone,
        withEvents: input.withEvents,
      }),
    ),
});
