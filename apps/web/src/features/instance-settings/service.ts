import "server-only";

import { createLogger } from "@rallly/logger";
import { Context, Effect, Layer } from "effect";
import { env } from "@/env";
import { appVersion } from "@/lib/constants";
import { updateCheckResponseSchema } from "./schema";
import type { UpdateStatus } from "./utils";
import { resolveUpdateStatus } from "./utils";

const logger = createLogger("update-check");

const UPDATE_CHECK_TIMEOUT_MS = 3_000;

/**
 * The running version and the API that knows the latest one. Without either
 * there is nothing to check. Tests provide a value instead of mutating the
 * environment.
 */
export const UpdateCheckConfig = Context.Reference<{
  version: string | undefined;
  apiBaseUrl: string | undefined;
}>("rallly/instance-settings/UpdateCheckConfig", {
  defaultValue: () => ({ version: appVersion, apiBaseUrl: env.API_BASE_URL }),
});

/**
 * Asks the Rallly API if a newer version is available. A failed check is
 * logged and answers null: it must not break the page that shows it.
 */
export class UpdateChecker extends Context.Service<
  UpdateChecker,
  {
    check(input: { instanceId: string }): Effect.Effect<UpdateStatus | null>;
  }
>()("rallly/instance-settings/UpdateChecker") {
  static readonly layer = Layer.succeed(
    UpdateChecker,
    UpdateChecker.of({
      check: Effect.fn("UpdateChecker.check")(function* ({ instanceId }) {
        const { version, apiBaseUrl } = yield* UpdateCheckConfig;
        if (!version || !apiBaseUrl) {
          return null;
        }

        const url = new URL("/api/updates", apiBaseUrl);
        url.searchParams.set("version", version);
        url.searchParams.set("instanceId", instanceId);

        return yield* Effect.tryPromise({
          // One Promise for the request and its body, so the signal and the
          // time limit cover both.
          try: async (signal) => {
            const res = await fetch(url, {
              signal,
              next: { revalidate: 3600 },
            });
            return res.ok
              ? { ok: true as const, body: (await res.json()) as unknown }
              : { ok: false as const, status: res.status };
          },
          catch: (error) => error,
        }).pipe(
          // Node fetch has no default timeout: without this a hung upstream
          // holds the streamed slot open indefinitely on a cold cache.
          Effect.timeout(UPDATE_CHECK_TIMEOUT_MS),
          Effect.map((res) => {
            if (!res.ok) {
              logger.warn(
                { instanceId, version, status: res.status },
                "Update check returned a non-success status",
              );
              return null;
            }
            const parsed = updateCheckResponseSchema.safeParse(res.body);
            if (!parsed.success) {
              logger.warn(
                { instanceId, version, issues: parsed.error.issues },
                "Update check returned an invalid response",
              );
              return null;
            }
            return resolveUpdateStatus({ version, response: parsed.data });
          }),
          Effect.catch((error) =>
            Effect.sync(() => {
              logger.warn(
                { error, instanceId, version },
                "Failed to check for updates",
              );
              return null;
            }),
          ),
        );
      }),
    }),
  );
}
