import "server-only";

import type { calendar_v3 } from "@googleapis/calendar";
import { auth, calendar } from "@googleapis/calendar";
import * as z from "zod";
import { env } from "@/env";
import type {
  BusyTimesResult,
  CalendarEventInput,
  CalendarInfo,
  CalendarService,
} from "@/features/calendars/types";
import {
  getCalendarErrorReasons,
  getGoogleErrorStatus,
  toBusyTimes,
  toGoogleEvent,
} from "./utils";

// A finalize request waits for these calls. Google's client would otherwise
// wait without limit and repeat a failed request on its own.
const EVENT_REQUEST_OPTIONS = { timeout: 5_000, retry: false };
const LIST_REQUEST_OPTIONS = { timeout: 30_000 };
const BUSY_REQUEST_OPTIONS = { timeout: 10_000, retry: false };

// The most calendars Google answers for in one free/busy request.
const BUSY_REQUEST_MAX_CALENDARS = 50;

function createOAuth2Client() {
  return new auth.OAuth2({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    // A token refresh takes no options of its own.
    transporterOptions: { timeout: 5_000 },
  });
}

export class GoogleCalendarService implements CalendarService {
  private readonly client: calendar_v3.Calendar;
  static credentialsSchema = z.object({
    accessToken: z.string(),
    refreshToken: z.string().optional(),
  });
  constructor(params: {
    credentials: z.infer<typeof GoogleCalendarService.credentialsSchema>;
  }) {
    const oauth2Client = createOAuth2Client();

    oauth2Client.setCredentials({
      access_token: params.credentials.accessToken,
      refresh_token: params.credentials.refreshToken,
    });

    this.client = calendar({
      version: "v3",
      auth: oauth2Client,
    });
  }

  static async refreshAccessToken(refreshToken: string) {
    const oauth2Client = createOAuth2Client();
    oauth2Client.setCredentials({ refresh_token: refreshToken });
    // Without an access token this always asks for one.
    const { token } = await oauth2Client.getAccessToken();
    if (!token) {
      throw new Error("Google returned no access token");
    }
    const { expiry_date } = oauth2Client.credentials;
    return {
      accessToken: token,
      expiresAt: expiry_date ? new Date(expiry_date) : undefined,
    };
  }

  async listCalendars(): Promise<CalendarInfo[]> {
    const calendarList = await this.client.calendarList.list(
      {},
      LIST_REQUEST_OPTIONS,
    );

    if (!calendarList.data.items) {
      return [];
    }

    return calendarList.data.items.map((item) => ({
      id: item.id as string,
      timeZone: item.timeZone ?? undefined,
      name: item.summary ?? "No name",
      isPrimary: Boolean(item.primary),
      isSelected: Boolean(item.selected),
      isDeleted: Boolean(item.deleted),
      // The scope for creating events covers only calendars the user owns.
      isWritable: item.accessRole === "owner",
      _rawData: item,
    }));
  }

  async listBusyTimes({
    calendarIds,
    start,
    end,
  }: {
    calendarIds: string[];
    start: Date;
    end: Date;
  }): Promise<BusyTimesResult> {
    const batches: string[][] = [];
    for (let i = 0; i < calendarIds.length; i += BUSY_REQUEST_MAX_CALENDARS) {
      batches.push(calendarIds.slice(i, i + BUSY_REQUEST_MAX_CALENDARS));
    }
    const results = await Promise.allSettled(
      batches.map((ids) =>
        this.client.freebusy.query(
          {
            requestBody: {
              timeMin: start.toISOString(),
              timeMax: end.toISOString(),
              items: ids.map((id) => ({ id })),
            },
          },
          BUSY_REQUEST_OPTIONS,
        ),
      ),
    );
    const answers = results.flatMap((result) =>
      result.status === "fulfilled" ? [result.value.data] : [],
    );
    return {
      busyTimes: answers.flatMap(toBusyTimes),
      requestErrors: results.flatMap((result) =>
        result.status === "rejected" ? [result.reason] : [],
      ),
      calendarErrorReasons: answers.flatMap(getCalendarErrorReasons),
    };
  }

  async createEvent({
    calendarId,
    event,
  }: {
    calendarId: string;
    event: CalendarEventInput;
  }) {
    try {
      const { data } = await this.client.events.insert(
        {
          calendarId,
          sendUpdates: "all",
          requestBody: toGoogleEvent(event),
        },
        EVENT_REQUEST_OPTIONS,
      );
      return { url: getEventUrl(data) };
    } catch (error) {
      // The id is taken by an earlier attempt whose answer never arrived.
      if (getGoogleErrorStatus(error) !== 409) {
        throw error;
      }
      const { data } = await this.client.events.get(
        { calendarId, eventId: event.id },
        EVENT_REQUEST_OPTIONS,
      );
      // The host deleted it since, and a deleted event keeps its id.
      if (data.status === "cancelled") {
        throw error;
      }
      return { url: getEventUrl(data) };
    }
  }

  async removeEvent({
    calendarId,
    eventId,
    notifyGuests,
  }: {
    calendarId: string;
    eventId: string;
    notifyGuests: boolean;
  }) {
    try {
      await this.client.events.delete(
        {
          calendarId,
          eventId,
          sendUpdates: notifyGuests ? "all" : "none",
        },
        EVENT_REQUEST_OPTIONS,
      );
    } catch (error) {
      const status = getGoogleErrorStatus(error);
      if (status !== 404 && status !== 410) {
        throw error;
      }
    }
  }
}

function getEventUrl(event: calendar_v3.Schema$Event) {
  return event.htmlLink ?? "https://calendar.google.com/calendar";
}
