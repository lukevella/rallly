import { subject } from "@casl/ability";
import { prisma } from "@rallly/database";
import { TRPCError } from "@trpc/server";
import * as z from "zod";
import { sendScheduledEventCanceledEmails } from "@/features/scheduled-event/mutations";
import { defineAbilityForMember } from "@/features/space/member/ability";
import { router, spaceProcedure } from "../trpc";

export const events = router({
  cancel: spaceProcedure
    .input(
      z.object({
        eventId: z.string(),
        /** Email the attendees that the event is canceled. */
        notifyParticipants: z.boolean().default(true),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const memberAbility = defineAbilityForMember({
        user: ctx.user,
        space: ctx.space,
      });

      const event = await prisma.scheduledEvent.findFirst({
        where: { id: input.eventId, spaceId: ctx.space.id },
        include: {
          user: { select: { name: true, email: true } },
          polls: {
            select: { user: { select: { name: true, email: true } } },
            take: 1,
          },
        },
      });

      if (!event) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Event not found",
        });
      }

      if (memberAbility.cannot("cancel", subject("ScheduledEvent", event))) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You do not have permission to cancel this event",
        });
      }

      // Atomically update only if not already canceled to ensure idempotency
      const { count } = await prisma.scheduledEvent.updateMany({
        where: {
          id: input.eventId,
          status: { not: "canceled" },
        },
        data: {
          status: "canceled",
          sequence: { increment: 1 },
        },
      });

      // Already canceled — skip notifications
      if (count === 0 || !input.notifyParticipants) {
        return;
      }

      // Calendars only honor a cancellation from the invite's organizer:
      // the poll's owner, as the invite names them, whoever cancels it.
      const organizer = event.polls[0]?.user ?? event.user;
      await sendScheduledEventCanceledEmails({
        eventId: input.eventId,
        organizer: { name: organizer.name, email: organizer.email },
      });
    }),
});
