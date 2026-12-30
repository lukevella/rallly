import "server-only";

import { Context, Data, Effect, Layer } from "effect";
import { env } from "@/env";
import { OUTLOOK_CALENDAR_SCOPES } from "@/features/calendars/constants";
import { GoogleCalendarService } from "@/features/calendars/google/service";
import {
  describeGoogleError,
  getGoogleRequestFailure,
} from "@/features/calendars/google/utils";
import { OutlookCalendarService } from "@/features/calendars/microsoft/service";
import {
  describeMicrosoftError,
  getMicrosoftRequestFailure,
} from "@/features/calendars/microsoft/utils";
import type { CalendarService } from "@/features/calendars/types";
import type { CredentialsInfo } from "@/features/credentials/data";
import { GoogleAuth } from "@/features/credentials/google/service";
import { MicrosoftAuth } from "@/features/credentials/microsoft/service";
import type { Database } from "@/lib/effect/db";

/** A calendar provider call rejected; `cause` is the provider's error. */
export class CalendarProviderError extends Data.TaggedError(
  "CalendarProviderError",
)<{ cause: unknown }> {}

/** Why a provider call failed, and what may be logged of its error. */
export function readCalendarError({
  provider,
  error,
}: {
  provider: string;
  error: unknown;
}) {
  return provider === "microsoft"
    ? {
        reason: getMicrosoftRequestFailure(error),
        details: describeMicrosoftError(error),
      }
    : {
        reason: getGoogleRequestFailure(error),
        details: describeGoogleError(error),
      };
}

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
      const microsoftAuth = yield* MicrosoftAuth;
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
            case "microsoft": {
              const accessToken = yield* microsoftAuth
                .getAccessToken({
                  credential,
                  scopes: OUTLOOK_CALENDAR_SCOPES,
                  authority: env.MICROSOFT_TENANT_ID,
                })
                .pipe(
                  Effect.mapError(
                    ({ cause }) => new CalendarProviderError({ cause }),
                  ),
                );
              return new OutlookCalendarService({ accessToken });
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
    Layer.provide([GoogleAuth.layer, MicrosoftAuth.layer]),
  );
}
