import { TRPCError } from "@trpc/server";
import { isEventTypesEnabled } from "@/features/event-types/constants";
import { getEventTypes } from "@/features/event-types/data";
import { middleware, router, spaceProcedure } from "../trpc";

const requireEventTypesEnabled = middleware(async ({ next }) => {
  if (!isEventTypesEnabled) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Event types are not enabled",
    });
  }
  return next();
});

const eventTypeProcedure = spaceProcedure.use(requireEventTypesEnabled);

export const eventTypes = router({
  list: eventTypeProcedure.query(async ({ ctx }) => {
    const eventTypes = await getEventTypes(ctx.contentScope);
    return { eventTypes };
  }),
});
