import { mergeRouters, router } from "../trpc";
import { polls } from "./polls";
import { search } from "./search";

export const appRouter = mergeRouters(
  router({
    polls,
    search,
  }),
);

export type AppRouter = typeof appRouter;
