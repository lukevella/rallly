import { mergeRouters, router } from "../trpc";
import { calendars } from "./calendars";
import { eventTypes } from "./event-types";
import { polls } from "./polls";
import { search } from "./search";

export const appRouter = mergeRouters(
  router({
    eventTypes,
    polls,
    search,
    calendars,
  }),
);

export type AppRouter = typeof appRouter;
