import { mergeRouters, router } from "../trpc";
import { calendars } from "./calendars";
import { polls } from "./polls";
import { search } from "./search";

export const appRouter = mergeRouters(
  router({
    calendars,
    polls,
    search,
  }),
);

export type AppRouter = typeof appRouter;
