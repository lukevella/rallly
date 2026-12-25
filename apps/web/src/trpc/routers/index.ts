import { mergeRouters, router } from "../trpc";
import { eventTypes } from "./event-types";
import { polls } from "./polls";
import { search } from "./search";

export const appRouter = mergeRouters(
  router({
    eventTypes,
    polls,
    search,
  }),
);

export type AppRouter = typeof appRouter;
