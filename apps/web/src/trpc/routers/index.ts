import { mergeRouters, router } from "../trpc";
import { calendars } from "./calendars";
import { eventTypes } from "./event-types";
import { polls } from "./polls";
import { search } from "./search";
import { spaces } from "./spaces";

export const appRouter = mergeRouters(
  router({
    eventTypes,
    polls,
    search,
    spaces,
    calendars,
  }),
);

export type AppRouter = typeof appRouter;
