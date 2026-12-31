"use server";

import { sendEventRsvpConfirmationEmail } from "@rallly/emails/templates/event-rsvp-confirmation";
import { createLogger } from "@rallly/logger";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import * as z from "zod";
import { getSpaceBranding } from "@/emails/branding";
import { toEmailConferencing } from "@/emails/conferencing";
import { sendsParticipantEmail } from "@/emails/participants";
import { parseConferencing } from "@/features/conferencing/data";
import { getConferencingUri } from "@/features/conferencing/utils";
import { parseLocation } from "@/features/location/data";
import { formatLocationText } from "@/features/location/utils";
import {
  getEventAcceptedCount,
  getPublicScheduledEvent,
  getScheduledEventRsvpEmailData,
} from "@/features/scheduled-event/data";
import { cancelRsvp, createRsvp } from "@/features/scheduled-event/mutations";
import {
  formatEventDateTime,
  getRegistrationRefusal,
} from "@/features/scheduled-event/utils";
import { getLocale } from "@/i18n/server/get-locale";
import { authLib, getSession } from "@/lib/auth";
import {
  getDeviceDateTimeConfig,
  getDeviceTimeZone,
} from "@/lib/datetime/server";
import type { TimeFormat } from "@/lib/datetime/types";
import { runEffect } from "@/lib/effect/run";
import { actionClient, authActionClient } from "@/lib/safe-action/server";
import { createIcsEvent } from "@/lib/utils/ics";

const logger = createLogger("scheduled-event");

// Runs inside `after()` so the form response never waits on it. A missing
// event or a failed ICS build downgrades gracefully — the email still goes
// out, just without the attachment.
async function sendRsvpConfirmation({
  eventId,
  name,
  email,
  status,
  locale,
  timeZone,
  deviceTimeZone,
  timeFormat,
}: {
  eventId: string;
  name: string;
  email: string;
  status: "accepted" | "declined";
  locale: string;
  timeZone?: string;
  deviceTimeZone?: string;
  timeFormat?: TimeFormat;
}) {
  const event = await getScheduledEventRsvpEmailData(eventId);

  if (
    !event ||
    !sendsParticipantEmail("event_rsvp_confirmation", event.space)
  ) {
    return;
  }

  const location = parseLocation(event.location, {
    scheduledEventId: event.id,
  });
  const conferencing = parseConferencing(event.conferencing, {
    scheduledEventId: event.id,
  });
  const locationText = location ? formatLocationText(location) : undefined;
  const conferencingUri = conferencing
    ? getConferencingUri(conferencing)
    : undefined;

  const descriptionParts: string[] = [];
  if (event.description) {
    descriptionParts.push(event.description);
  }
  if (conferencingUri) {
    descriptionParts.push(conferencingUri);
  }

  const icsEvent = createIcsEvent({
    uid: event.uid,
    sequence: event.sequence,
    title: event.title,
    description:
      descriptionParts.length > 0 ? descriptionParts.join("\n\n") : undefined,
    location: locationText ?? conferencingUri,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    timeZone: event.timeZone ?? undefined,
    recipientTimeZone: deviceTimeZone,
    organizer: {
      name: event.host.name,
      email: event.host.email,
    },
    attendees: [
      {
        name,
        email,
        partstat: status === "accepted" ? "ACCEPTED" : "DECLINED",
      },
    ],
    method: "request",
    status: "CONFIRMED",
  });

  if (icsEvent.error) {
    logger.error(
      { error: icsEvent.error, eventId },
      "Failed to generate RSVP confirmation ICS",
    );
  }

  const { date, time } = formatEventDateTime({
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    timeZone: event.timeZone,
    inviteeTimeZone: timeZone,
    locale,
    timeFormat,
  });

  await sendEventRsvpConfirmationEmail({
    to: email,
    locale,
    branding: await getSpaceBranding(event.space),
    ...(icsEvent.value
      ? {
          icalEvent: {
            filename: "invite.ics",
            method: "request" as const,
            content: icsEvent.value,
          },
        }
      : {}),
    props: {
      title: event.title,
      hostName: event.host.name,
      response: status,
      date,
      time,
      location: locationText,
      conferencing: conferencing
        ? toEmailConferencing(conferencing)
        : undefined,
    },
  });
}

export const submitRsvpAction = actionClient
  .metadata({ actionName: "submit_rsvp" })
  .inputSchema(
    z.object({
      eventId: z.string(),
      name: z.string().trim().min(1).max(100),
      email: z.email(),
      status: z.enum(["accepted", "declined"]),
    }),
  )
  .action(async ({ parsedInput }) => {
    const { eventId, name, email, status } = parsedInput;

    // createRsvp makes the binding check. This one keeps a visitor who is
    // refused from being given a guest account below.
    const [event, acceptedCount] = await Promise.all([
      getPublicScheduledEvent(eventId),
      getEventAcceptedCount({ eventId }),
    ]);
    const reason = getRegistrationRefusal({
      event,
      acceptedCount,
      now: new Date(),
    });
    if (reason) {
      return { ok: false, reason } as const;
    }

    // Tie the registration to a session so guests can manage it (e.g. cancel)
    // without an account. Reuse an existing session — anonymous or real —
    // otherwise create a fresh anonymous one.
    const session = await getSession();
    let inviteeId: string;
    if (session?.user) {
      inviteeId = session.user.id;
    } else {
      const { user } = await authLib.api.signInAnonymous({
        headers: await headers(),
      });
      inviteeId = user.id;
    }

    // Request APIs are unavailable inside after(), so resolve the invitee's
    // locale and zone here and pass them through.
    // The device zone, not the poll preview override, is where the invitee
    // is: it anchors floating times in this and later attachments.
    const [locale, { timeZone, timeFormat }, deviceTimeZone] =
      await Promise.all([
        getLocale(),
        getDeviceDateTimeConfig(),
        getDeviceTimeZone(),
      ]);

    const result = await runEffect(
      createRsvp({
        eventId,
        name,
        email,
        status,
        inviteeId,
        locale,
        timeZone: deviceTimeZone,
      }),
    );

    if (result.ok) {
      after(() =>
        sendRsvpConfirmation({
          eventId,
          name,
          email,
          status,
          locale,
          timeZone,
          deviceTimeZone,
          timeFormat,
        }),
      );
    }

    return result;
  });

export const registerForEventAction = authActionClient
  .metadata({ actionName: "register_for_event" })
  .inputSchema(z.object({ eventId: z.string() }))
  .action(async ({ ctx, parsedInput }) => {
    const { eventId } = parsedInput;

    // The device zone, not the poll preview override, is where the invitee
    // is: it anchors floating times in this and later attachments.
    const [locale, { timeZone, timeFormat }, deviceTimeZone] =
      await Promise.all([
        getLocale(),
        getDeviceDateTimeConfig(),
        getDeviceTimeZone(),
      ]);

    const result = await runEffect(
      createRsvp({
        eventId,
        name: ctx.user.name,
        email: ctx.user.email,
        status: "accepted",
        inviteeId: ctx.user.id,
        locale,
        timeZone: deviceTimeZone,
      }),
    );

    if (result.ok) {
      after(() =>
        sendRsvpConfirmation({
          eventId,
          name: ctx.user.name,
          email: ctx.user.email,
          status: "accepted",
          locale,
          timeZone,
          deviceTimeZone,
          timeFormat,
        }),
      );
    }

    return result;
  });

export const cancelRsvpAction = actionClient
  .metadata({ actionName: "cancel_rsvp" })
  .inputSchema(
    z.object({
      // The invite uid is an unguessable token that acts as proof of
      // ownership, so the registrant can cancel without re-authenticating.
      inviteUid: z.string().min(1).max(255),
    }),
  )
  .action(async ({ parsedInput }) => {
    const result = await runEffect(
      cancelRsvp({ inviteUid: parsedInput.inviteUid }),
    );

    // A not_found result means the RSVP is already gone, so the page is
    // stale either way.
    refresh();

    return result;
  });
