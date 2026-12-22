import type { Prisma, PrismaClient } from "@rallly/database";
import { Context, Data, Effect, Exit } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  batch,
  Database,
  DatabaseError,
  fromPrisma,
  query,
  Transaction,
  transaction,
  txQuery,
} from "./db";

describe("fromPrisma", () => {
  it("resolves to the thunk's value", async () => {
    const value = await Effect.runPromise(
      fromPrisma(() => Promise.resolve({ count: 3 })),
    );
    expect(value).toEqual({ count: 3 });
  });

  it("fails with DatabaseError carrying the rejection as cause", async () => {
    const rejection = new Error("connection refused");
    const error = await Effect.runPromise(
      Effect.flip(fromPrisma(() => Promise.reject(rejection))),
    );
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.cause).toBe(rejection);
  });

  it("defers the call until the effect runs", async () => {
    let calls = 0;
    const effect = fromPrisma(() => {
      calls++;
      return Promise.resolve(calls);
    });
    expect(calls).toBe(0);
    await Effect.runPromise(effect);
    await Effect.runPromise(effect);
    expect(calls).toBe(2);
  });
});

class Refused extends Data.TaggedError("Refused")<{ reason: string }> {}

/**
 * Stands in for Prisma's interactive transaction contract: the callback gets
 * a client of its own, a resolved callback commits, a rejected one rolls back
 * and rejects with the same error.
 */
function fakePrisma({
  commitError,
  commitDelay = 0,
}: {
  commitError?: Error;
  commitDelay?: number;
} = {}) {
  const log: string[] = [];
  const tx = {} as Prisma.TransactionClient;
  const prisma = {
    $transaction: async (
      fn: (client: Prisma.TransactionClient) => Promise<unknown>,
      options?: unknown,
    ) => {
      log.push(options ? `begin ${JSON.stringify(options)}` : "begin");
      let value: unknown;
      try {
        value = await fn(tx);
      } catch (error) {
        log.push("rollback");
        throw error;
      }
      if (commitError) {
        throw commitError;
      }
      if (commitDelay > 0) {
        await new Promise((resolve) => setTimeout(resolve, commitDelay));
      }
      log.push("commit");
      return value;
    },
  } as unknown as PrismaClient;
  return { prisma, tx, log };
}

describe("query", () => {
  it("calls the Database client and returns the result", async () => {
    const prisma = {
      poll: { count: () => Promise.resolve(3) },
    } as unknown as PrismaClient;
    const count = await Effect.runPromise(
      query((db) => db.poll.count()).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(count).toBe(3);
  });

  it("fails with DatabaseError carrying the rejection as cause", async () => {
    const { prisma } = fakePrisma();
    const rejection = new Error("connection refused");
    const error = await Effect.runPromise(
      Effect.flip(query(() => Promise.reject(rejection))).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.cause).toBe(rejection);
  });

  it("uses the open transaction's client", async () => {
    const { prisma, tx } = fakePrisma();
    const client = await Effect.runPromise(
      transaction(query((db) => Promise.resolve({ db }))).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(client.db).toBe(tx);
  });
});

describe("txQuery", () => {
  it("uses the open transaction's client", async () => {
    const { prisma, tx } = fakePrisma();
    const client = await Effect.runPromise(
      transaction(txQuery((client) => Promise.resolve({ client }))).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(client.client).toBe(tx);
  });

  it("rolls back and fails with DatabaseError when the query rejects", async () => {
    const { prisma, log } = fakePrisma();
    const rejection = new Error("deadlock detected");
    const error = await Effect.runPromise(
      Effect.flip(transaction(txQuery(() => Promise.reject(rejection)))).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.cause).toBe(rejection);
    expect(log).toEqual(["begin", "rollback"]);
  });

  it("does not compile outside a transaction", () => {
    expectTypeOf(txQuery((tx) => tx.poll.count())).toEqualTypeOf<
      Effect.Effect<number, DatabaseError, Transaction>
    >();
  });
});

describe("transaction", () => {
  it("commits and returns the effect's value", async () => {
    const { prisma, log } = fakePrisma();
    const value = await Effect.runPromise(
      transaction(Effect.succeed(3)).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(value).toBe(3);
    expect(log).toEqual(["begin", "commit"]);
  });

  it("gives the effect the transaction client under both services", async () => {
    const { prisma, tx } = fakePrisma();
    const clients = await Effect.runPromise(
      transaction(
        Effect.all({
          transaction: Transaction,
          database: Database.use(({ client }) => Effect.succeed(client)),
        }),
      ).pipe(Effect.provide(Database.layer(() => prisma))),
    );
    expect(clients.transaction).toBe(tx);
    expect(clients.database).toBe(tx);
  });

  it("rolls back a typed failure and keeps it in the error channel", async () => {
    const { prisma, log } = fakePrisma();
    const refused = new Refused({ reason: "full" });
    const error = await Effect.runPromise(
      transaction(Effect.fail(refused)).pipe(
        Effect.flip,
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(error).toBe(refused);
    expect(log).toEqual(["begin", "rollback"]);
  });

  it("rolls back a defect and keeps it a defect", async () => {
    const { prisma, log } = fakePrisma();
    const defect = new Error("bug");
    const exit = await Effect.runPromiseExit(
      transaction(Effect.die(defect)).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(exit).toEqual(Exit.die(defect));
    expect(log).toEqual(["begin", "rollback"]);
  });

  it("fails with DatabaseError when the transaction itself fails", async () => {
    const commitError = new Error("transaction expired");
    const { prisma } = fakePrisma({ commitError });
    const error = await Effect.runPromise(
      transaction(Effect.succeed(3)).pipe(
        Effect.flip,
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.cause).toBe(commitError);
  });

  it("passes its options to Prisma", async () => {
    const { prisma, log } = fakePrisma();
    await Effect.runPromise(
      transaction(Effect.void, {
        isolationLevel: "Serializable",
        timeout: 15_000,
      }).pipe(Effect.provide(Database.layer(() => prisma))),
    );
    expect(log[0]).toBe(
      'begin {"isolationLevel":"Serializable","timeout":15000}',
    );
  });

  it("joins the open transaction when nested", async () => {
    const { prisma, tx, log } = fakePrisma();
    const client = await Effect.runPromise(
      transaction(transaction(Transaction)).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(client).toBe(tx);
    expect(log).toEqual(["begin", "commit"]);
  });

  it("rolls back the whole transaction on a nested typed failure", async () => {
    const { prisma, log } = fakePrisma();
    const refused = new Refused({ reason: "full" });
    const error = await Effect.runPromise(
      transaction(transaction(Effect.fail(refused))).pipe(
        Effect.flip,
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(error).toBe(refused);
    expect(log).toEqual(["begin", "rollback"]);
  });

  it("keeps the services the effect was given", async () => {
    const Greeting = Context.Reference<string>("test/Greeting", {
      defaultValue: () => "default",
    });
    const { prisma } = fakePrisma();
    const value = await Effect.runPromise(
      transaction(Greeting).pipe(
        Effect.provideService(Greeting, "provided"),
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(value).toBe("provided");
  });

  it("rolls back when the caller is interrupted", async () => {
    const { prisma, log } = fakePrisma();
    await Effect.runPromise(
      transaction(Effect.never).pipe(
        Effect.timeoutOption("10 millis"),
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(log).toEqual(["begin", "rollback"]);
  });

  it("finishes the rollback before the interruption completes", async () => {
    const { prisma, log } = fakePrisma();
    const cleanup = Effect.promise(
      () => new Promise((resolve) => setTimeout(resolve, 30)),
    ).pipe(Effect.andThen(Effect.sync(() => log.push("cleanup"))));
    const exit = await Effect.runPromiseExit(
      transaction(Effect.never.pipe(Effect.ensuring(cleanup))).pipe(
        Effect.onInterrupt(() => Effect.sync(() => log.push("interrupted"))),
        Effect.provide(Database.layer(() => prisma)),
      ),
      { signal: AbortSignal.timeout(10) },
    );
    expect(Exit.hasInterrupts(exit)).toBe(true);
    expect(log).toEqual(["begin", "cleanup", "rollback", "interrupted"]);
  });

  it("waits for a commit that is under way when interrupted", async () => {
    const { prisma, log } = fakePrisma({ commitDelay: 30 });
    const exit = await Effect.runPromiseExit(
      transaction(Effect.succeed(3)).pipe(
        Effect.onInterrupt(() => Effect.sync(() => log.push("interrupted"))),
        Effect.provide(Database.layer(() => prisma)),
      ),
      { signal: AbortSignal.timeout(10) },
    );
    expect(Exit.hasInterrupts(exit)).toBe(true);
    expect(log).toEqual(["begin", "commit", "interrupted"]);
  });

  it("does not compile for a Transaction requirement outside a transaction", () => {
    const needsTransaction = Transaction.use(() => Effect.void);
    const { prisma } = fakePrisma();
    const provided = needsTransaction.pipe(
      Effect.provide(Database.layer(() => prisma)),
    );
    // @ts-expect-error Transaction is only provided by `transaction`
    const run = () => Effect.runPromise(provided);
    expect(run).toBeTypeOf("function");
  });
});

describe("batch", () => {
  /** Queries are lazy, like a `PrismaPromise`: they run when awaited. */
  function lazyClient(name: string, log: string[]) {
    const query = (label: string) => () => ({
      // biome-ignore lint/suspicious/noThenProperty: stands in for PrismaPromise
      then: (resolve: (value: string) => void) => {
        log.push(`${name}.${label}`);
        resolve(label);
      },
    });
    return {
      user: { delete: query("first") },
      poll: { delete: query("second") },
    } as unknown as Prisma.TransactionClient;
  }

  const queries = (db: Prisma.TransactionClient) =>
    [
      db.user.delete({ where: { id: "1" } }),
      db.poll.delete({ where: { id: "1" } }),
    ] as const;

  it("hands Prisma the queries as one array", async () => {
    const log: string[] = [];
    const prisma = Object.assign(lazyClient("root", log), {
      $transaction: async (batched: PromiseLike<unknown>[]) => {
        log.push(`batch of ${batched.length}`);
        return ["a", "b"];
      },
    }) as unknown as PrismaClient;
    const result = await Effect.runPromise(
      batch(queries).pipe(Effect.provide(Database.layer(() => prisma))),
    );
    expect(result).toEqual(["a", "b"]);
    expect(log).toEqual(["batch of 2"]);
  });

  it("fails with DatabaseError when Prisma rejects", async () => {
    const rejection = new Error("deadlock");
    const prisma = Object.assign(lazyClient("root", []), {
      $transaction: () => Promise.reject(rejection),
    }) as unknown as PrismaClient;
    const error = await Effect.runPromise(
      batch(queries).pipe(
        Effect.flip,
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.cause).toBe(rejection);
  });

  it("runs in order on the open transaction's client", async () => {
    const log: string[] = [];
    const tx = lazyClient("tx", log);
    const prisma = {
      $transaction: (
        fn: (client: Prisma.TransactionClient) => Promise<unknown>,
      ) => fn(tx),
    } as unknown as PrismaClient;
    const result = await Effect.runPromise(
      transaction(batch(queries)).pipe(
        Effect.provide(Database.layer(() => prisma)),
      ),
    );
    expect(result).toEqual(["first", "second"]);
    expect(log).toEqual(["tx.first", "tx.second"]);
  });
});
