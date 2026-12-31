import { getBusyTimes } from "@/features/calendars/busy-times/data";
import { busyTimesQuerySchema } from "@/features/calendars/busy-times/schema";
import { scheduleCalendarErrorSync } from "@/features/calendars/mutations";
import { runEffect } from "@/lib/effect/run";
import { createRateLimitMiddleware } from "../rate-limit";
import { privateProcedure, router } from "../trpc";

export const calendars = router({
  // Every call asks the calendar provider, so it is limited.
  busyTimes: privateProcedure
    .use(createRateLimitMiddleware("calendar_busy_times", 60, "1 m"))
    .input(busyTimesQuerySchema)
    .query(async ({ ctx, input }) => {
      const userId = ctx.user.id;
      const { unreadableConnectionIds, ...result } = await getBusyTimes({
        userId,
        email: ctx.user.email,
        start: input.start,
        end: input.end,
        timeZone: input.timeZone,
        withEvents: input.withEvents,
      });
      if (unreadableConnectionIds.length > 0) {
        await runEffect(
          scheduleCalendarErrorSync({
            userId,
            connectionIds: unreadableConnectionIds,
          }),
        );
      }
      return result;
    }),
});
