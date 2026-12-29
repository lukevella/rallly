import "server-only";

import { createLogger } from "@rallly/logger";
import { Context, Data, Effect, Layer } from "effect";
import { getCalendarAccess } from "@/features/calendars/data";
import {
  describeGoogleError,
  getGoogleRequestFailure,
} from "@/features/calendars/google/utils";
import { createCalendarService } from "@/features/calendars/service";
import type {
  CalendarEventInput,
  CalendarRequestFailure,
  CalendarService,
} from "@/features/calendars/types";
import { canCreateCalendarEvents } from "@/features/calendars/utils";
import { loadCredential } from "@/features/credentials/data";
import { CALENDAR_REQUEST_TIMEOUT_MS } from "./constants";
import { getCalendarAccountConnection } from "./data";

const logger = createLogger("calendars/entry");

export class CalendarRequestError extends Data.TaggedError(
  "CalendarRequestError",
)<{ reason: CalendarRequestFailure }> {}

/**
 * Whether events may still be created for the host with this email. Turned
 * off, an event that was waiting for its create gets Rallly's invites instead;
 * removals go on.
 */
export const AllowCalendarEventCreation = Context.Reference<
  (email: string) => boolean
>("rallly/calendars/AllowCalendarEventCreation", {
  defaultValue: () => (email) => getCalendarAccess(email).calendarEvents,
});

type CalendarTarget = {
  userId: string;
  provider: string;
  providerAccountId: string;
  calendarId: string;
};

/** Creates and removes events in a user's own calendar. */
export class CalendarEvents extends Context.Service<
  CalendarEvents,
  {
    create(params: {
      target: CalendarTarget;
      event: CalendarEventInput;
    }): Effect.Effect<{ url: string }, CalendarRequestError>;
    remove(params: {
      target: CalendarTarget;
      eventId: string;
      notifyGuests: boolean;
    }): Effect.Effect<void, CalendarRequestError>;
  }
>()("rallly/calendars/CalendarEvents") {
  static readonly layer = Layer.succeed(
    CalendarEvents,
    CalendarEvents.of({
      create: ({ target, event }) =>
        request({
          target,
          action: "create",
          run: (service) =>
            service.createEvent({ calendarId: target.calendarId, event }),
        }),
      remove: ({ target, eventId, notifyGuests }) =>
        request({
          target,
          action: "remove",
          run: (service) =>
            service.removeEvent({
              calendarId: target.calendarId,
              eventId,
              notifyGuests,
            }),
        }),
    }),
  );
}

const request = Effect.fnUntraced(function* <A>({
  target: { userId, provider, providerAccountId },
  action,
  run,
}: {
  target: CalendarTarget;
  action: "create" | "remove";
  run: (service: CalendarService) => Promise<A>;
}) {
  const fail = (error: unknown) => {
    const reason = getGoogleRequestFailure(error);
    // A grant the user withdrew is their choice, not a fault.
    logger[reason === "access_revoked" ? "warn" : "error"](
      { ...describeGoogleError(error), userId, provider, action, reason },
      "Calendar event request failed",
    );
    return new CalendarRequestError({ reason });
  };

  const credential = yield* Effect.tryPromise({
    try: async () => {
      const connection = await getCalendarAccountConnection({
        userId,
        provider,
        providerAccountId,
      });
      return connection ? await loadCredential(connection.credentialId) : null;
    },
    catch: fail,
  });
  if (
    !credential ||
    !canCreateCalendarEvents({ provider, scopes: credential.scopes })
  ) {
    return yield* new CalendarRequestError({ reason: "access_revoked" });
  }

  // Two steps, because a timeout does not stop a promise that has started: a
  // slow token refresh would go on to create an event nobody waits for.
  return yield* Effect.tryPromise({
    try: () => createCalendarService({ provider, credential }),
    catch: fail,
  }).pipe(
    Effect.flatMap((service) =>
      Effect.tryPromise({ try: () => run(service), catch: fail }),
    ),
    Effect.timeoutOrElse({
      duration: CALENDAR_REQUEST_TIMEOUT_MS,
      orElse: () => Effect.fail(fail(new Error("Calendar request timed out"))),
    }),
  );
});
