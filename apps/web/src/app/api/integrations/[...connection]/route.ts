import { Effect } from "effect";
import { env } from "@/env";
import {
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_CALENDAR_SCOPES,
  OUTLOOK_CALENDAR_SCOPES,
} from "@/features/calendars/constants";
import { getCalendarAccess } from "@/features/calendars/data";
import { OutlookMailbox } from "@/features/calendars/microsoft/service";
import {
  createCalendarConnection,
  setInitialDefaultCalendar,
  syncCalendars,
} from "@/features/calendars/mutations";
import { CalendarProvider } from "@/features/calendars/service";
import {
  canReadGoogleCalendars,
  canReadOutlookCalendars,
} from "@/features/calendars/utils";
import {
  enabledConferencingProviders,
  MICROSOFT_TEAMS_SCOPES,
  WEBEX_SCOPES,
} from "@/features/conferencing/constants";
import { createConferencingConnection } from "@/features/conferencing/mutations";
import { ConferencingMeetings } from "@/features/conferencing/service";
import {
  canCreateMeetSpaces,
  GOOGLE_MEET_SCOPE,
  getMicrosoftTeamsAuthority,
} from "@/features/conferencing/utils";
import { saveOAuthCredentials } from "@/features/credentials/mutations";
import { getSession } from "@/lib/auth";
import { runEffect } from "@/lib/effect/run";
import { OAuthConnectionRefusedError } from "@/lib/oauth/errors";
import { GoogleOAuthClient } from "@/lib/oauth/providers/google";
import { MicrosoftOAuthClient } from "@/lib/oauth/providers/microsoft";
import { WebexOAuthClient } from "@/lib/oauth/providers/webex";
import { ZoomOAuthClient } from "@/lib/oauth/providers/zoom";
import { OAuthIntegration } from "@/lib/oauth/server";
import type { OAuthClient } from "@/lib/oauth/types";
import { track, trackSystemEvent, withPostHog } from "@/lib/posthog";

type Integration =
  | "google-calendar"
  | "google-meet"
  | "microsoft-teams"
  | "outlook-calendar"
  | "webex"
  | "zoom";

// The settings page each integration is connected from.
const eventCategories: Record<Integration, "calendars" | "conferencing"> = {
  "google-calendar": "calendars",
  "outlook-calendar": "calendars",
  "google-meet": "conferencing",
  "microsoft-teams": "conferencing",
  webex: "conferencing",
  zoom: "conferencing",
};

async function requireSessionUserId() {
  const session = await getSession();
  if (!session?.user) {
    throw new Error("User not found");
  }
  return session.user.id;
}

function conferencingOnConnect({
  integrationId,
  displayName,
}: {
  integrationId: Integration;
  displayName: string;
}): NonNullable<OAuthClient["onConnect"]> {
  return async ({ provider, tokens, providerAccountId, userInfo }) => {
    const userId = await requireSessionUserId();

    await runEffect(
      Effect.gen(function* () {
        const credential = yield* saveOAuthCredentials({
          userId,
          provider,
          providerAccountId,
          tokens,
        });

        yield* createConferencingConnection({
          userId,
          provider,
          integrationId,
          credentialId: credential.id,
          providerAccountId,
          userInfo,
          displayName,
        });
      }).pipe(Effect.provide(ConferencingMeetings.layer)),
    );
  };
}

function calendarOnConnect({
  integrationId,
  displayName,
  canCreateEvents,
}: {
  integrationId: Integration;
  displayName: string;
  canCreateEvents: boolean;
}): NonNullable<OAuthClient["onConnect"]> {
  return async ({ provider, tokens, providerAccountId, userInfo }) => {
    const userId = await requireSessionUserId();

    await runEffect(
      Effect.gen(function* () {
        const credential = yield* saveOAuthCredentials({
          userId,
          provider,
          providerAccountId,
          tokens,
        });

        const connection = yield* createCalendarConnection({
          userId,
          provider,
          integrationId,
          credentialId: credential.id,
          providerAccountId,
          userInfo,
          displayName,
        });

        // The connection was saved just above, so it can't be missing.
        yield* syncCalendars({ userId, connectionId: connection.id }).pipe(
          Effect.catchTag("CalendarConnectionNotFoundError", Effect.die),
        );

        if (canCreateEvents) {
          yield* setInitialDefaultCalendar({
            userId,
            connectionId: connection.id,
          });
        }
      }).pipe(Effect.provide(CalendarProvider.layer)),
    );
  };
}

function hasOutlookMailbox(accessToken: string) {
  return runEffect(
    Effect.gen(function* () {
      const mailbox = yield* OutlookMailbox;
      yield* mailbox.check({ accessToken });
      return true;
    }).pipe(
      Effect.catchTags({
        MissingMailboxError: () => Effect.succeed(false),
        // Rejects with Microsoft's own error, for the log.
        MailboxCheckError: (error) => Effect.die(error.cause),
      }),
      Effect.provide(OutlookMailbox.layer),
    ),
  );
}

const { handler } = OAuthIntegration<Integration>({
  basePath: "/api/integrations",
  onEvent: async (event) => {
    const { type, integrationId } = event;
    const captured = {
      event: `${eventCategories[integrationId]}:${type}`,
      properties: {
        integration: integrationId,
        ...("reason" in event && {
          reason: event.reason,
          provider_error: event.providerError,
          provider_error_code: event.providerErrorCode,
        }),
      },
    };
    // The administrator may have no Rallly account.
    if (type === "admin_consent_complete" || type === "admin_consent_fail") {
      trackSystemEvent(captured);
      return;
    }
    const session = await getSession();
    if (session) {
      track(session.user, captured);
    }
  },
  getIntegration: async ({ integrationId, callbackUrl, flow }) => {
    switch (integrationId) {
      case "google-calendar": {
        const session = await getSession();
        const access = getCalendarAccess(session?.user?.email);
        if (!access.calendars) {
          return null;
        }
        if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
          return null;
        }
        return new GoogleOAuthClient({
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          callbackUrl,
          scopes: [
            ...GOOGLE_CALENDAR_SCOPES,
            // Can be left unticked: the calendars then only check for conflicts.
            ...(access.calendarEvents ? [GOOGLE_CALENDAR_EVENTS_SCOPE] : []),
            "https://www.googleapis.com/auth/userinfo.email",
            "https://www.googleapis.com/auth/userinfo.profile",
          ],
          onConnect: async (params) => {
            if (!canReadGoogleCalendars(params.tokens.scopes)) {
              throw new OAuthConnectionRefusedError("missing_permission");
            }
            await calendarOnConnect({
              integrationId,
              displayName: "Google Calendar",
              canCreateEvents: access.calendarEvents,
            })(params);
          },
        });
      }
      case "outlook-calendar": {
        if (!env.MICROSOFT_CLIENT_ID || !env.MICROSOFT_CLIENT_SECRET) {
          return null;
        }
        // An administrator who approves the app may have no Rallly account.
        const session = await getSession();
        const access = getCalendarAccess(session?.user?.email);
        if (flow === "connect" && !access.outlookCalendar) {
          return null;
        }
        return new MicrosoftOAuthClient({
          tenant: env.MICROSOFT_TENANT_ID,
          clientId: env.MICROSOFT_CLIENT_ID,
          clientSecret: env.MICROSOFT_CLIENT_SECRET,
          callbackUrl,
          scopes: OUTLOOK_CALENDAR_SCOPES,
          onConnect: async (params) => {
            if (!canReadOutlookCalendars(params.tokens.scopes)) {
              throw new OAuthConnectionRefusedError("missing_permission");
            }
            // A work account can sign in without having a mailbox. Asked
            // before anything is saved, so no empty connection is left.
            const hasMailbox = await hasOutlookMailbox(
              params.tokens.accessToken,
            );
            if (!hasMailbox) {
              throw new OAuthConnectionRefusedError("no_mailbox");
            }
            await calendarOnConnect({
              integrationId,
              displayName: "Outlook Calendar",
              canCreateEvents: access.calendarEvents,
            })(params);
          },
        });
      }
      case "google-meet": {
        if (
          !enabledConferencingProviders.includes("meet") ||
          !env.GOOGLE_CLIENT_ID ||
          !env.GOOGLE_CLIENT_SECRET
        ) {
          return null;
        }
        return new GoogleOAuthClient({
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          callbackUrl,
          scopes: [
            GOOGLE_MEET_SCOPE,
            "https://www.googleapis.com/auth/userinfo.email",
            "https://www.googleapis.com/auth/userinfo.profile",
          ],
          onConnect: async (params) => {
            if (!canCreateMeetSpaces(params.tokens.scopes)) {
              throw new OAuthConnectionRefusedError("missing_permission");
            }
            await conferencingOnConnect({
              integrationId,
              displayName: "Google Meet",
            })(params);
          },
        });
      }
      case "zoom": {
        if (
          !enabledConferencingProviders.includes("zoom") ||
          !env.ZOOM_CLIENT_ID ||
          !env.ZOOM_CLIENT_SECRET
        ) {
          return null;
        }
        return new ZoomOAuthClient({
          clientId: env.ZOOM_CLIENT_ID,
          clientSecret: env.ZOOM_CLIENT_SECRET,
          callbackUrl,
          scopes: ["meeting:write:meeting", "user:read:user"],
          onConnect: conferencingOnConnect({
            integrationId,
            displayName: "Zoom",
          }),
        });
      }
      case "webex": {
        if (
          !enabledConferencingProviders.includes("webex") ||
          !env.WEBEX_CLIENT_ID ||
          !env.WEBEX_CLIENT_SECRET
        ) {
          return null;
        }
        return new WebexOAuthClient({
          clientId: env.WEBEX_CLIENT_ID,
          clientSecret: env.WEBEX_CLIENT_SECRET,
          callbackUrl,
          scopes: WEBEX_SCOPES,
          onConnect: conferencingOnConnect({
            integrationId,
            displayName: "Webex",
          }),
        });
      }
      case "microsoft-teams": {
        if (
          !enabledConferencingProviders.includes("teams") ||
          !env.MICROSOFT_CLIENT_ID ||
          !env.MICROSOFT_CLIENT_SECRET
        ) {
          return null;
        }
        return new MicrosoftOAuthClient({
          tenant: getMicrosoftTeamsAuthority(env.MICROSOFT_TENANT_ID),
          clientId: env.MICROSOFT_CLIENT_ID,
          clientSecret: env.MICROSOFT_CLIENT_SECRET,
          callbackUrl,
          scopes: MICROSOFT_TEAMS_SCOPES,
          onConnect: async (params) => {
            // An account without a Teams license signs in fine and only
            // fails when a poll is finalized, so it is refused here instead.
            const check = await runEffect(
              ConferencingMeetings.use((meetings) =>
                meetings.checkTeamsHost({
                  accessToken: params.tokens.accessToken,
                }),
              ).pipe(Effect.provide(ConferencingMeetings.layer)),
            );
            if (!check.ok && check.reason === "refused") {
              throw new OAuthConnectionRefusedError("cannot_host_meetings");
            }
            await conferencingOnConnect({
              integrationId,
              displayName: "Microsoft Teams",
            })(params);
          },
        });
      }
      default:
        return null;
    }
  },
});

const handlerWithPostHog = withPostHog(async (req) => handler(req));

export const GET = handlerWithPostHog;
export const POST = handlerWithPostHog;
