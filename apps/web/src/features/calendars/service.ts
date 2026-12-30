import "server-only";

import { Context, Effect, Layer } from "effect";
import { env } from "@/env";
import { OUTLOOK_CALENDAR_SCOPES } from "@/features/calendars/constants";
import { createGoogleCalendar } from "@/features/calendars/google/service";
import { toGoogleCalendarError } from "@/features/calendars/google/utils";
import { createOutlookCalendar } from "@/features/calendars/microsoft/service";
import { toOutlookCalendarError } from "@/features/calendars/microsoft/utils";
import type { CalendarService } from "@/features/calendars/types";
import { CalendarProviderError } from "@/features/calendars/types";
import type { CredentialsInfo } from "@/features/credentials/data";
import { GoogleAuth } from "@/features/credentials/google/service";
import { MicrosoftAuth } from "@/features/credentials/microsoft/service";
import type { Database } from "@/lib/effect/db";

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
                  Effect.mapError(({ cause }) => toGoogleCalendarError(cause)),
                );
              return createGoogleCalendar({ auth });
            }
            case "microsoft": {
              const accessToken = yield* microsoftAuth
                .getAccessToken({
                  credential,
                  scopes: OUTLOOK_CALENDAR_SCOPES,
                  authority: env.MICROSOFT_TENANT_ID,
                })
                .pipe(
                  Effect.mapError(({ cause }) => toOutlookCalendarError(cause)),
                );
              return createOutlookCalendar({ accessToken });
            }
            default: {
              const cause = new Error(`Unsupported provider: ${provider}`);
              return yield* new CalendarProviderError({
                reason: "unreachable",
                details: { err: cause },
                cause,
              });
            }
          }
        }),
      });
    }),
  );

  static readonly layer = CalendarProvider.layerNoDeps.pipe(
    Layer.provide([GoogleAuth.layer, MicrosoftAuth.layer]),
  );
}
