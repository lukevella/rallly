import "server-only";

import type { Effect } from "effect";
import { Cause, Exit } from "effect";
import type { AppError } from "@/lib/errors/app-error";
import { DatabaseError } from "./db";
import { runtime } from "./runtime";

/**
 * Runs a mutation Effect from a server action. The type is the contract: the
 * action has provided every feature layer (`never` requirements) and folded
 * every domain error with `Effect.catchTags`, either into a return value the
 * client handles or into an `AppError` for the safe-action error handler. A
 * domain error the action forgot to map is a compile error, not a 500.
 *
 * Failures reject the way the Promise code they replace threw: an `AppError`
 * as itself, a `DatabaseError` as its driver error, so `handleServerError`
 * and Sentry see exactly what they saw before the mutation moved.
 */
export async function runAction<A>(
  effect: Effect.Effect<A, AppError | DatabaseError>,
) {
  const exit = await runtime.runPromiseExit(effect);
  if (Exit.isSuccess(exit)) {
    return exit.value;
  }
  const error = Cause.squash(exit.cause);
  throw error instanceof DatabaseError ? error.cause : error;
}
