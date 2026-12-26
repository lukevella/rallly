"use server";

import { subject } from "@casl/ability";
import { Effect } from "effect";
import { refresh } from "next/cache";
import { CalendarEvents } from "@/features/calendars/entry/service";
import { getScheduledEventForCancellation } from "@/features/scheduled-event/data";
import { cancelScheduledEvent } from "@/features/scheduled-event/mutations";
import { cancelScheduledEventSchema } from "@/features/scheduled-event/schema";
import { getActiveSpaceForUser } from "@/features/space/data";
import { defineAbilityForMember } from "@/features/space/member/ability";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { authActionClient } from "@/lib/safe-action/server";

// Lives with the route rather than in features/scheduled-event: the gate needs
// the space feature, and space already imports scheduled-event.
export const cancelScheduledEventAction = authActionClient
  .metadata({ actionName: "cancel_scheduled_event" })
  .inputSchema(cancelScheduledEventSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getActiveSpaceForUser(ctx.user.id);

    if (!space) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "No active space found",
      });
    }

    const event = await getScheduledEventForCancellation({
      eventId: parsedInput.eventId,
      spaceId: space.id,
    });

    if (!event) {
      throw new AppError({ code: "NOT_FOUND", message: "Event not found" });
    }

    const ability = defineAbilityForMember({ user: ctx.user, space });

    if (ability.cannot("cancel", subject("ScheduledEvent", event))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You do not have permission to cancel this event",
      });
    }

    const { calendarRemoval } = await runEffect(
      cancelScheduledEvent({
        eventId: event.id,
        organizer: event.organizer,
        notifyParticipants: parsedInput.notifyParticipants,
      }).pipe(Effect.provide(CalendarEvents.layer)),
    );

    // The events list is server rendered.
    refresh();

    return { calendarRemoval };
  });
