import "server-only";

import type { Effect } from "effect";
import { Cause, Exit } from "effect";
import type { AppError } from "@/lib/errors/app-error";
import type { Database } from "./db";
import { DatabaseError } from "./db";
import { runtime } from "./runtime";

/**
 * The one way Promise code runs a mutation Effect: server actions, route
 * handlers, cron, tRPC, `emails/queue.ts`, `lib/auth.ts`, and a Promise
 * callback inside a mutation (`after()`).
 *
 * The type is the contract: the caller has provided every feature layer
 * (only `Database`, which the runtime carries, may be left) and folded every
 * domain error with `Effect.catchTags`, either into a return value it handles
 * or into an `AppError` for its error handler. A domain error the caller
 * forgot to map is a compile error, not a 500.
 *
 * Failures reject the way the Promise code they replace threw: an `AppError`
 * as itself, a `DatabaseError` as its driver error, so `handleServerError`,
 * the API error mapping and Sentry grouping see the error itself.
 * `runtime.runPromise` would reject with the
 * `DatabaseError` wrapper instead.
 */
export async function runEffect<A>(
  effect: Effect.Effect<A, AppError | DatabaseError, Database>,
) {
  const exit = await runtime.runPromiseExit(effect);
  if (Exit.isSuccess(exit)) {
    return exit.value;
  }
  const error = Cause.squash(exit.cause);
  throw error instanceof DatabaseError ? error.cause : error;
}
