import { mergeRouters, router } from "../trpc";
import { auth } from "./auth";
import { calendars } from "./calendars";
import { eventTypes } from "./event-types";
import { polls } from "./polls";
import { search } from "./search";
import { spaces } from "./spaces";

export const appRouter = mergeRouters(
  router({
    auth,
    eventTypes,
    polls,
    search,
    spaces,
    calendars,
  }),
);

export type AppRouter = typeof appRouter;
