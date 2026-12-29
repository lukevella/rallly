import "server-only";

import { Context, Data, Effect, Layer } from "effect";
import { GoogleCalendarService } from "@/features/calendars/google/service";
import type { CalendarService } from "@/features/calendars/types";
import type { CredentialsInfo } from "@/features/credentials/data";
import { GoogleAuth } from "@/features/credentials/google/service";
import type { Database } from "@/lib/effect/db";

/** A calendar provider call rejected; `cause` is the provider's error. */
export class CalendarProviderError extends Data.TaggedError(
  "CalendarProviderError",
)<{ cause: unknown }> {}

/** Opens a user's calendar account at its provider. */
export class CalendarProvider extends Context.Service<
  CalendarProvider,
  {
    connect(params: {
      provider: string;
      credential: CredentialsInfo;
    }): Effect.Effect<CalendarService, CalendarProviderError, Database>;
  }
>()("rallly/calendars/CalendarProvider") {
  static readonly layerNoDeps = Layer.effect(
    CalendarProvider,
    Effect.gen(function* () {
      const googleAuth = yield* GoogleAuth;
      return CalendarProvider.of({
        connect: Effect.fn("CalendarProvider.connect")(function* ({
          provider,
          credential,
        }) {
          switch (provider) {
            case "google": {
              const auth = yield* googleAuth
                .signIn(credential)
                .pipe(
                  Effect.mapError(
                    ({ cause }) => new CalendarProviderError({ cause }),
                  ),
                );
              return new GoogleCalendarService({ auth });
            }
            default:
              return yield* new CalendarProviderError({
                cause: new Error(`Unsupported provider: ${provider}`),
              });
          }
        }),
      });
    }),
  );

  static readonly layer = CalendarProvider.layerNoDeps.pipe(
    Layer.provide(GoogleAuth.layer),
  );
}
