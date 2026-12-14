import { prisma } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import { shortUrl } from "@rallly/utils/absolute-url";
import { nanoid } from "@rallly/utils/nanoid";
import { TRPCError } from "@trpc/server";
import { after } from "next/server";
import * as z from "zod";
import { recordPollActivities } from "@/features/activity/mutations";
import { resolveSpaceTier } from "@/features/billing/utils";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { canUserManagePoll, hasPollAdminAccess } from "@/features/poll/data";
import { checkOpenPollCapacity } from "@/features/poll/limit/mutations";
import {
  createPollAsUser,
  limitPollCreation,
  limitPollUpdate,
  sendPollCreatedEmail,
  updatePollAsUser,
} from "@/features/poll/mutations";
import { schedulePoll } from "@/features/poll/schedule/mutations";
import { createPollSchema, updatePollSchema } from "@/features/poll/schema";
import { queueReviewRequest } from "@/features/review-request/mutations";
import { sendScheduledEventCanceledEmails } from "@/features/scheduled-event/mutations";
import { getActiveSpaceForUser } from "@/features/space/data";
import type { SpaceTier } from "@/features/space/schema";
import {
  isSpaceAttributionHidden,
  isSpaceBrandingActive,
} from "@/features/space/utils";
import { scheduleWebhookDispatch } from "@/features/webhook/mutations";
import { AppError } from "@/lib/errors/app-error";
import { track } from "@/lib/posthog";
import {
  possiblyPublicProcedure,
  privateProcedure,
  publicProcedure,
  requireUserMiddleware,
  router,
  spaceProcedure,
} from "../trpc";
import { invites } from "./polls/invites";

// A poll's paid features follow the poll's space, which is not always the
// active one: the admin page authorizes against the poll's space, so a
// member of several spaces can manage a poll outside the space they have
// selected. A poll outside any space falls back to the active space, the
// tier its admin page shows. The active tier is the coerced DTO's, so both
// branches agree with the client gate.
function getPollTier({
  space,
  activeSpaceTier,
}: {
  space: { tier: SpaceTier } | null;
  activeSpaceTier: SpaceTier;
}) {
  return space ? resolveSpaceTier(space.tier) : activeSpaceTier;
}

// The deprecated make/modify procedures answered these refusals with tRPC
// errors, which the pages that still call them expect.
const legacyRefusals = {
  POLL_SCHEDULED: {
    code: "CONFLICT",
    message: "A scheduled poll cannot be edited",
  },
  TENTATIVE_VOTES_IN_USE: {
    code: "BAD_REQUEST",
    message:
      "Tentative votes cannot be turned off once participants have used them",
  },
  NO_OPTIONS: {
    code: "BAD_REQUEST",
    message: "A poll must have at least one option",
  },
  TIME_ZONE_REQUIRED: {
    code: "BAD_REQUEST",
    message: "A time poll needs a time zone",
  },
  TIME_ZONE_LOCKED_BY_VOTES: {
    code: "BAD_REQUEST",
    message: "A time zone can't be set after votes have been cast",
  },
} as const;

function throwLegacyRefusal(code: keyof typeof legacyRefusals): never {
  throw new TRPCError(legacyRefusals[code]);
}

async function withLegacyErrors<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) {
      if (error.code === "CONFERENCING_NOT_CONNECTED") {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Conferencing provider is not connected",
        });
      }
      if (error.code === "NOT_FOUND") {
        throw new TRPCError({ code: "NOT_FOUND" });
      }
      if (error.code === "TOO_MANY_REQUESTS") {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many requests",
          cause: error,
        });
      }
    }
    throw error;
  }
}

const logger = createLogger("trpc/polls");
export const polls = router({
  invites,
  // Deprecated: kept so a page loaded before createPollAction and
  // updatePollAction shipped can still save. Remove once those pages have
  // aged out (one release after the actions ship). Same middleware, input and
  // response shapes as before; the work is shared with the actions.
  make: possiblyPublicProcedure
    .input(createPollSchema)
    .use(requireUserMiddleware)
    .use(async ({ ctx, next }) => {
      await withLegacyErrors(() =>
        limitPollCreation({
          userId: ctx.user.id,
          isGuest: ctx.user.isGuest,
          ip: ctx.ip,
          event: ctx.event,
        }),
      );
      return next();
    })
    .mutation(async ({ ctx, input }) => {
      const activeSpace = ctx.user.isGuest
        ? null
        : await getActiveSpaceForUser(ctx.user.id);

      if (!ctx.user.isGuest && !activeSpace) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You must be a member of a space to create a poll",
        });
      }

      const result = await withLegacyErrors(() =>
        createPollAsUser({
          user: ctx.user,
          spaceId: activeSpace?.id ?? null,
          input,
        }),
      );

      if (!result.ok) {
        if (result.error.code === "TIME_ZONE_REQUIRED") {
          throwLegacyRefusal(result.error.code);
        }
        return result as Exclude<
          typeof result,
          { error: { code: "TIME_ZONE_REQUIRED" } }
        >;
      }

      if (!ctx.user.isGuest) {
        const { id: userId, locale } = ctx.user;
        after(() =>
          sendPollCreatedEmail({
            userId,
            locale,
            pollId: result.data.id,
            title: result.title,
          }),
        );
      }

      return { ok: true as const, data: result.data };
    }),
  // Deprecated: see `make`.
  modify: possiblyPublicProcedure
    .input(updatePollSchema)
    .use(requireUserMiddleware)
    .use(async ({ ctx, next }) => {
      await withLegacyErrors(() =>
        limitPollUpdate({ userId: ctx.user.id, event: ctx.event }),
      );
      return next();
    })
    .mutation(async ({ input, ctx }) => {
      if (!(await hasPollAdminAccess(input.pollId, ctx.user.id))) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You do not have permission to update this poll",
        });
      }

      const result = await withLegacyErrors(() =>
        updatePollAsUser({ user: ctx.user, input }),
      );

      if (!result.ok && result.error.code !== "INAPPROPRIATE_CONTENT") {
        throwLegacyRefusal(result.error.code);
      }

      return result.ok
        ? { ok: true as const }
        : {
            ok: false as const,
            error: { code: "INAPPROPRIATE_CONTENT" as const },
          };
    }),
  // END LEGACY ROUTES
  get: publicProcedure
    .input(
      z.object({
        urlId: z.string(),
      }),
    )
    .query(async ({ input, ctx }) => {
      const res = await prisma.poll.findUnique({
        select: {
          id: true,
          timeZone: true,
          title: true,
          location: true,
          conferencing: true,
          description: true,
          createdAt: true,
          status: true,
          closedReason: true,
          hideParticipants: true,
          disableComments: true,
          allowTentativeVotes: true,
          hideScores: true,
          requireParticipantEmail: true,
          options: {
            select: {
              id: true,
              startTime: true,
              duration: true,
            },
            orderBy: {
              startTime: "asc",
            },
          },
          user: {
            select: {
              id: true,
              name: true,
              image: true,
              banned: true,
            },
          },
          userId: true,
          deleted: true,
          spaceId: true,
          space: {
            select: {
              name: true,
              image: true,
              tier: true,
              showBranding: true,
              hideAttribution: true,
              primaryColor: true,
            },
          },
          muted: true,
          scheduledEvent: {
            select: {
              id: true,
              start: true,
              end: true,
              allDay: true,
              status: true,
            },
          },
        },
        where: {
          id: input.urlId,
        },
      });

      // A deleted poll is treated as if it never existed, for everyone
      // including its owner and space managers. A banned creator's poll is
      // hidden the same way: it is usually a scam lure and the page gate is
      // not the only way to reach this read.
      if (!res || res.deleted || res.user?.banned) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Poll not found",
        });
      }
      const inviteLink = shortUrl(`/invite/${res.id}`);

      const canManage = ctx.user
        ? await canUserManagePoll(ctx.user, res)
        : false;

      const event = res.scheduledEvent
        ? {
            id: res.scheduledEvent.id,
            start: res.scheduledEvent.start,
            duration: res.scheduledEvent.allDay
              ? 0
              : Math.trunc(
                  (res.scheduledEvent.end.getTime() -
                    res.scheduledEvent.start.getTime()) /
                    60_000,
                ),
            status: res.scheduledEvent.status,
          }
        : null;

      const { spaceBrandingAllowed, spaceAttributionConfigurable } =
        await getInstancePolicy();
      const brandingActive = res.space
        ? isSpaceBrandingActive({ ...res.space, spaceBrandingAllowed })
        : false;

      // `event` above is the shape clients read; the raw row would be a
      // second copy of the same booking in a public payload.
      const { scheduledEvent: _scheduledEvent, ...pollFields } = res;

      return {
        ...pollFields,
        space: res.space
          ? {
              ...res.space,
              showBranding: brandingActive,
              primaryColor: brandingActive ? res.space.primaryColor : null,
              hideAttribution: isSpaceAttributionHidden({
                ...res.space,
                spaceAttributionConfigurable,
              }),
            }
          : null,
        canManage,
        inviteLink,
        event,
      };
    }),
  book: spaceProcedure
    .input(
      z
        .object({
          pollId: z.string(),
          optionId: z.string(),
          notify: z
            .discriminatedUnion("mode", [
              z.object({ mode: z.literal("all") }),
              z.object({ mode: z.literal("none") }),
              z.object({
                mode: z.literal("selected"),
                participantIds: z.array(z.string()),
              }),
            ])
            .optional(),
          // Sent by pages loaded before `notify` replaced it. Remove once
          // no open page can still be on that build.
          notifyParticipantIds: z.array(z.string()).optional(),
        })
        .refine(
          (input) =>
            input.notify !== undefined ||
            input.notifyParticipantIds !== undefined,
          { message: "notify is required" },
        ),
    )
    .mutation(async ({ input, ctx }) => {
      const hasAccess = await hasPollAdminAccess(input.pollId, ctx.user.id);

      if (!hasAccess) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to book a date for this poll",
        });
      }

      const result = await schedulePoll({
        pollId: input.pollId,
        optionId: input.optionId,
        userId: ctx.user.id,
        notify: input.notify ?? {
          mode: "selected",
          participantIds: input.notifyParticipantIds ?? [],
        },
        source: "app",
      });

      if (!result.ok) {
        switch (result.reason) {
          case "notFound":
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Poll not found",
            });
          case "optionNotFound":
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Option not found",
            });
          case "alreadyScheduled":
            throw new TRPCError({
              code: "CONFLICT",
              message: "Poll is already scheduled",
            });
          case "unknownParticipants":
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Some participants are not on this poll",
            });
          case "conferencingFailed":
            throw new TRPCError({
              code: "PRECONDITION_FAILED",
              message: result.message,
              cause: new AppError({
                code: result.code,
                message: result.message,
              }),
            });
        }
      }

      await queueReviewRequest({
        userId: ctx.user.id,
        participantCount: result.participantCount,
      });

      return { skippedNotifications: result.skippedNotifications };
    }),
  reopen: privateProcedure
    .input(
      z.object({
        pollId: z.string(),
        /** Email the event's attendees that it's canceled, when the poll was scheduled. */
        notifyParticipants: z.boolean().default(true),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const hasAccess = await hasPollAdminAccess(input.pollId, ctx.user.id);

      if (!hasAccess) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to reopen this poll",
        });
      }

      const result = await prisma.$transaction(async (tx) => {
        // Row lock before the capacity check's advisory lock, the order
        // modify takes them in, so the two can't deadlock.
        await tx.$queryRaw`SELECT id FROM polls WHERE id = ${input.pollId} FOR UPDATE`;

        // The slot belongs to the poll's organizer, who may not be the
        // member reopening it.
        const target = await tx.poll.findUnique({
          where: { id: input.pollId },
          select: {
            status: true,
            userId: true,
            spaceId: true,
            scheduledEventId: true,
            user: { select: { name: true, email: true } },
          },
        });

        if (target?.userId && target.status !== "open") {
          const capacity = await checkOpenPollCapacity(tx, {
            userId: target.userId,
            spaceId: target.spaceId,
          });
          if (!capacity.ok) {
            return {
              refusal: capacity.usage,
              canceledEventId: null,
              organizer: null,
            };
          }
        }

        // Conditional transition: only the call that actually flips the
        // status appends a lifecycle event, so repeated or concurrent calls
        // can't record a reopen that didn't happen.
        const { count } = await tx.poll.updateMany({
          where: {
            id: input.pollId,
            status: { not: "open" },
          },
          data: {
            status: "open",
            closedReason: null,
            scheduledEventId: null,
          },
        });

        if (count === 0) {
          return { refusal: null, canceledEventId: null, organizer: null };
        }

        // The event is canceled, not deleted: attendees may already hold it
        // in their calendars, and a cancellation is what removes it there.
        let canceledEventId: string | null = null;
        if (target?.scheduledEventId) {
          const canceled = await tx.scheduledEvent.updateMany({
            where: {
              id: target.scheduledEventId,
              status: { not: "canceled" },
            },
            data: { status: "canceled", sequence: { increment: 1 } },
          });
          if (canceled.count > 0) {
            canceledEventId = target.scheduledEventId;
          }
        }

        await recordPollActivities(tx, [
          {
            pollId: input.pollId,
            type: "poll_reopened",
            userId: ctx.user.id,
            payload: {},
          },
        ]);
        scheduleWebhookDispatch({ pollId: input.pollId });
        // The booking invite named the poll's owner as organizer, and
        // calendars only honor a cancellation from that same organizer.
        return {
          refusal: null,
          canceledEventId,
          organizer: target?.user ?? null,
        };
      });

      const { refusal, canceledEventId, organizer } = result;

      // The reopen has committed, so a failed send is reported, not thrown.
      let notificationsFailed = false;
      if (canceledEventId && input.notifyParticipants) {
        try {
          await sendScheduledEventCanceledEmails({
            eventId: canceledEventId,
            organizer: organizer ?? {
              name: ctx.user.name,
              email: ctx.user.email,
            },
          });
        } catch (error) {
          logger.error(
            { error, pollId: input.pollId, eventId: canceledEventId },
            "Cancellation emails failed after reopening a scheduled poll",
          );
          notificationsFailed = true;
        }
      }

      if (refusal) {
        return {
          ok: false as const,
          error: { code: "OPEN_POLL_LIMIT_REACHED" as const, usage: refusal },
        };
      }

      track(ctx.user, {
        event: "poll_reopen",
        properties: {
          canceled_event: canceledEventId !== null,
          ...(canceledEventId
            ? { notify_participants: input.notifyParticipants }
            : {}),
        },
        groups: {
          poll: input.pollId,
        },
      });

      return { ok: true as const, notificationsFailed };
    }),
  close: possiblyPublicProcedure
    .input(
      z.object({
        pollId: z.string(),
      }),
    )
    .use(requireUserMiddleware)
    .mutation(async ({ input, ctx }) => {
      const hasAccess = await hasPollAdminAccess(input.pollId, ctx.user.id);

      if (!hasAccess) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to close this poll",
        });
      }

      await prisma.$transaction(async (tx) => {
        // Conditional transition, matching closePoll in features/poll/
        // mutations: an already-closed poll keeps its closedReason (so an
        // auto-close stays "auto"), and only the call that actually flips
        // the status appends a lifecycle event — repeated or concurrent
        // calls can't record a close that didn't happen. A scheduled poll is
        // final; closing it would let reopen delete the booked event.
        const { count } = await tx.poll.updateMany({
          where: {
            id: input.pollId,
            status: { notIn: ["closed", "scheduled"] },
          },
          data: {
            status: "closed",
            closedReason: "manual",
          },
        });

        if (count === 0) {
          return;
        }

        await recordPollActivities(tx, [
          {
            pollId: input.pollId,
            type: "poll_closed",
            userId: ctx.user.id,
            payload: { reason: "manual" },
          },
        ]);
        scheduleWebhookDispatch({ pollId: input.pollId });
      });

      track(ctx.user, {
        event: "poll_close",
        groups: {
          poll: input.pollId,
        },
      });
    }),
  duplicate: spaceProcedure
    .input(
      z.object({
        pollId: z.string(),
        newTitle: z.string().min(1),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const hasAccess = await hasPollAdminAccess(input.pollId, ctx.user.id);

      if (!hasAccess) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to duplicate this poll",
        });
      }

      const poll = await prisma.poll.findUnique({
        where: {
          id: input.pollId,
        },
        select: {
          location: true,
          description: true,
          timeZone: true,
          displayTimeZone: true,
          floating: true,
          hideParticipants: true,
          hideScores: true,
          requireParticipantEmail: true,
          disableComments: true,
          allowTentativeVotes: true,
          spaceId: true,
          space: { select: { tier: true } },
          kind: true,
          options: {
            select: {
              startTime: true,
              duration: true,
            },
          },
        },
      });

      if (!poll) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Poll not found" });
      }

      if (
        getPollTier({ space: poll.space, activeSpaceTier: ctx.space.tier }) !==
        "pro"
      ) {
        throw new TRPCError({
          code: "PAYMENT_REQUIRED",
          message:
            "You must have an active paid subscription to perform this action",
        });
      }

      const result = await prisma.$transaction(async (tx) => {
        const capacity = await checkOpenPollCapacity(tx, {
          userId: ctx.user.id,
          spaceId: poll.spaceId,
        });
        if (!capacity.ok) {
          return capacity;
        }

        const newPoll = await tx.poll.create({
          select: {
            id: true,
          },
          data: {
            id: nanoid(),
            title: input.newTitle,
            userId: ctx.user.id,
            timeZone: poll.timeZone,
            displayTimeZone: poll.displayTimeZone,
            floating: poll.floating,
            location: poll.location,
            spaceId: poll.spaceId,
            requireParticipantEmail: poll.requireParticipantEmail,
            description: poll.description,
            hideParticipants: poll.hideParticipants,
            hideScores: poll.hideScores,
            disableComments: poll.disableComments,
            allowTentativeVotes: poll.allowTentativeVotes,
            kind: poll.kind,
            options: {
              create: poll.options,
            },
          },
        });

        await recordPollActivities(tx, [
          {
            pollId: newPoll.id,
            type: "poll_created",
            userId: ctx.user.id,
            payload: { title: input.newTitle },
          },
        ]);
        scheduleWebhookDispatch({ pollId: newPoll.id });

        return { ok: true as const, newPoll };
      });

      if (!result.ok) {
        return {
          ok: false as const,
          error: {
            code: "OPEN_POLL_LIMIT_REACHED" as const,
            usage: result.usage,
          },
        };
      }

      return { ok: true as const, data: result.newPoll };
    }),
});
