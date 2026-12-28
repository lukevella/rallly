import type { Prisma, PrismaClient } from "@rallly/database";
import type { Cause } from "effect";
import { Context, Data, Effect, Exit, Layer } from "effect";

/**
 * A Prisma call that rejected. The cause is the driver's error, kept as a
 * defect: callers do not branch on it, they let it reach the boundary where
 * an uncaught throw would have gone before.
 */
export class DatabaseError extends Data.TaggedError("DatabaseError")<{
  cause: unknown;
}> {}

/**
 * Lifts a Promise into an Effect: a Promise based `data.ts` read. A call on
 * a Prisma client goes through `query` or `txQuery`.
 */
export function fromPrisma<A>(thunk: () => PromiseLike<A>) {
  return Effect.tryPromise({
    try: thunk,
    catch: (cause) => new DatabaseError({ cause }),
  });
}

type TransactionOptions = {
  isolationLevel?: Prisma.TransactionIsolationLevel;
  /** Milliseconds to wait for a connection. Prisma defaults to 2000. */
  maxWait?: number;
  /** Milliseconds before Prisma rolls back. Prisma defaults to 5000. */
  timeout?: number;
};

type BatchQueries = readonly Prisma.PrismaPromise<unknown>[];

type BatchResults<Q extends BatchQueries> = {
  -readonly [K in keyof Q]: Awaited<Q[K]>;
};

/**
 * The Prisma client. Inside `transaction` it is the transaction's client, so
 * an Effect that only needs `Database` takes part in whatever transaction its
 * caller opened. An Effect that is wrong outside a transaction requires
 * `Transaction` instead.
 *
 * `client` has no `$transaction`: `transaction` and `batch` are the only ways
 * to open one.
 * The live client is supplied by `runtime.ts`, so importing this module never
 * creates one.
 */
export class Database extends Context.Service<
  Database,
  {
    client: Prisma.TransactionClient;
    /** Used by `transaction`; a mutation never calls it. */
    runTransaction<A>(
      fn: (tx: Prisma.TransactionClient) => Promise<A>,
      options?: TransactionOptions,
    ): Promise<A>;
    /** Used by `batch`; a mutation never calls it. */
    runBatch<Q extends BatchQueries>(
      queries: (client: Prisma.TransactionClient) => Q,
    ): Promise<BatchResults<Q>>;
  }
>()("rallly/lib/Database") {
  static readonly layer = (getClient: () => PrismaClient) =>
    Layer.sync(Database, () => {
      const client = getClient();
      return Database.of({
        client,
        runTransaction: (fn, options) => client.$transaction(fn, options),
        runBatch: async <Q extends BatchQueries>(
          queries: (client: Prisma.TransactionClient) => Q,
        ) =>
          (await client.$transaction([...queries(client)])) as BatchResults<Q>,
      });
    });
}

/**
 * Runs a query on the `Database` client, which is the transaction's client
 * inside `transaction`.
 */
export function query<A>(
  run: (client: Prisma.TransactionClient) => PromiseLike<A>,
) {
  return Effect.gen(function* () {
    const { client } = yield* Database;
    return yield* fromPrisma(() => run(client));
  });
}

/**
 * The client of the open transaction. Only `transaction` provides it, so an
 * Effect that takes a lock or must commit with its caller's writes requires
 * it, and running that Effect outside a transaction does not compile.
 */
export class Transaction extends Context.Service<
  Transaction,
  Prisma.TransactionClient
>()("rallly/lib/Transaction") {}

/**
 * Runs a query on the open transaction's client, and does not compile outside
 * `transaction`. Use it for every query in a `transaction` body, so moving
 * one out is a type error. A `data.ts` read that must see the open
 * transaction takes this client as a parameter.
 */
export function txQuery<A>(
  run: (tx: Prisma.TransactionClient) => PromiseLike<A>,
) {
  return Effect.gen(function* () {
    const tx = yield* Transaction;
    return yield* fromPrisma(() => run(tx));
  });
}

/** Carries the inner Effect's failure through Prisma's callback. */
class Rollback<E> extends Error {
  constructor(readonly failure: Cause.Cause<E>) {
    super("Transaction rolled back");
  }
}

/**
 * Runs an Effect in a Prisma interactive transaction and commits when it
 * succeeds. A failure or defect rolls back, and comes out as it went in: a
 * typed error stays in the error channel. A transaction Prisma could not open,
 * keep open or commit is a `DatabaseError`.
 *
 * Interruption while the Effect runs rolls back. Once the Effect has succeeded
 * the commit is Prisma's and cannot be recalled, so an interruption then leaves
 * the write in place and skips the caller's next step. Either way it completes
 * only after Prisma has settled. A caller that adds a timeout must read the
 * state back before it retries.
 *
 * Nested calls join the open transaction, whose options stay in force. There
 * is no savepoint: an outer Effect that catches a nested failure commits what
 * the nested Effect wrote before it failed. A nested call also returns before
 * the commit, so do not nest a mutation that schedules `after()` work itself
 * (`schedulePoll`): that work would survive a rollback of the outer call.
 *
 * Keep third-party calls out, because the connection and its locks are held
 * until the Effect ends. Schedule `after()` work once `transaction` returns,
 * so a rolled back write announces nothing.
 */
export function transaction<A, E, R>(
  effect: Effect.Effect<A, E, R>,
  options?: TransactionOptions,
) {
  return Effect.gen(function* () {
    const { runTransaction } = yield* Database;
    const context = yield* Effect.context<Exclude<R, Database | Transaction>>();

    const run = async (signal: AbortSignal) =>
      runTransaction(async (tx) => {
        const joined = Database.of({
          client: tx,
          runTransaction: (fn) => fn(tx),
          // A `PrismaPromise` starts when it is awaited, so these run in order.
          runBatch: async <Q extends BatchQueries>(
            queries: (client: Prisma.TransactionClient) => Q,
          ) => {
            const results: unknown[] = [];
            for (const query of queries(tx)) {
              results.push(await query);
            }
            return results as BatchResults<Q>;
          },
        });
        const exit = await Effect.runPromiseExitWith(context)(
          effect.pipe(
            Effect.provideService(Transaction, tx),
            Effect.provideService(Database, joined),
          ) as Effect.Effect<A, E, Exclude<R, Database | Transaction>>,
          { signal },
        );
        if (Exit.isFailure(exit)) {
          throw new Rollback(exit.cause);
        }
        return exit.value;
      }, options);

    // Not `tryPromise`: on interruption it aborts the signal but does not wait
    // for the promise, so the caller would go on while the locks are held.
    return yield* Effect.callback<A, Rollback<E> | DatabaseError>(
      (resume, signal) => {
        const settled = run(signal).then(
          (value) => resume(Effect.succeed(value)),
          (error) =>
            resume(
              Effect.fail(
                error instanceof Rollback
                  ? (error as Rollback<E>)
                  : new DatabaseError({ cause: error }),
              ),
            ),
        );
        return Effect.promise(() => settled);
      },
    ).pipe(
      Effect.catchIf(
        (error): error is Rollback<E> => error instanceof Rollback,
        (error) => Effect.failCause(error.failure),
      ),
    );
  });
}

/**
 * Runs queries that do not depend on each other's results in one transaction
 * and returns their results in order: Prisma's array form of `$transaction`.
 * Prisma applies the same 5 second default timeout as to `transaction`, and a
 * slower run rolls back. Inside `transaction` the queries join the open one.
 */
export function batch<const Q extends BatchQueries>(
  queries: (client: Prisma.TransactionClient) => Q,
) {
  return Effect.gen(function* () {
    const { runBatch } = yield* Database;
    return yield* fromPrisma(() => runBatch(queries));
  });
}
