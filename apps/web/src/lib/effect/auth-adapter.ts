import "server-only";

import { authLib } from "@/lib/auth";
import { fromPrisma } from "./db";

type InternalAdapter = Awaited<typeof authLib.$context>["internalAdapter"];

// Better-Auth's internal adapter writes through the same Prisma client, and
// for sessions and verification values through secondary storage. A rejection
// is a store failure like any Prisma call, so it fails with `DatabaseError`
// and `runEffect` rethrows the adapter's own error.
export function fromAuthAdapter<A>(
  run: (adapter: InternalAdapter) => Promise<A>,
) {
  return fromPrisma(async () => run((await authLib.$context).internalAdapter));
}
