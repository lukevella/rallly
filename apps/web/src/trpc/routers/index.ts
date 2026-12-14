import { mergeRouters, router } from "../trpc";
import { auth } from "./auth";
import { calendars } from "./calendars";
import { eventTypes } from "./event-types";
import { events } from "./events";
import { polls } from "./polls";
import { search } from "./search";

export const appRouter = mergeRouters(
  router({
    auth,
    eventTypes,
    events,
    polls,
    search,
    calendars,
  }),
);

export type AppRouter = typeof appRouter;
