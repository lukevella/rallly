import { TRPCError } from "@trpc/server";
import { createRatelimit } from "@/lib/rate-limit";
import { t } from "./init";

export const createRateLimitMiddleware = (
  name: string,
  requests: number,
  duration: "1 m" | "1 h",
  // "ip" for a limit a caller must not escape by shedding their session.
  { by = "caller" }: { by?: "caller" | "ip" } = {},
) => {
  const ratelimit = createRatelimit(requests, duration);

  return t.middleware(async ({ ctx, next }) => {
    const key = by === "ip" ? ctx.ip && `ip:${ctx.ip}` : ctx.identifier;

    if (ctx.event) {
      ctx.event.rateLimiter = ratelimit?.name ?? "none";
    }

    // An unknown caller (no session, no address) is not limited, so
    // unrelated visitors never share one bucket.
    if (!ratelimit || !key) {
      return next();
    }

    const { success, remainingPoints } = await ratelimit.limit(
      `${name}:${key}`,
    );

    if (ctx.event) {
      ctx.event.rateLimiterRemainingPoints = remainingPoints;
    }

    if (!success) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: "Too many requests",
      });
    }

    return next();
  });
};
