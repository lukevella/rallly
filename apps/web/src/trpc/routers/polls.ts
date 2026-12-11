import { Prisma, prisma } from "@rallly/database";
import { sendNewPollEmail } from "@rallly/emails/templates/new-poll";
import { absoluteUrl, shortUrl } from "@rallly/utils/absolute-url";
import { nanoid } from "@rallly/utils/nanoid";
import { TRPCError } from "@trpc/server";
import { after } from "next/server";
import * as z from "zod";
import { getInstanceBranding } from "@/emails/branding";
import { recordPollActivities } from "@/features/activity/mutations";
import { getPollChanges } from "@/features/activity/utils";
import { resolveSpaceTier } from "@/features/billing/utils";
import {
  getConnectedConferencingProviders,
  parsePollConferencing,
} from "@/features/conferencing/data";
import { pollConferencingSchema } from "@/features/conferencing/schema";
import { moderatedLinkText } from "@/features/conferencing/utils";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { moderateContent } from "@/features/moderation/mutations";
import { canUserManagePoll, hasPollAdminAccess } from "@/features/poll/data";
import {
  assertOpenPollCapacity,
  checkOpenPollCapacity,
  OpenPollLimitError,
} from "@/features/poll/limit/mutations";
import { promoteWaitlist } from "@/features/poll/participant/waitlist/mutations";
import { schedulePoll } from "@/features/poll/schedule/mutations";
import { MAX_POLL_DESCRIPTION_LENGTH } from "@/features/poll/schema";
import {
  getLegacyDateOptionFixes,
  resolveEditEntryTimeZone,
  resolveEditedPollZones,
  toCreatedPollTimes,
} from "@/features/poll/utils";
import { queueReviewRequest } from "@/features/review-request/mutations";
import { getActiveSpaceForUser } from "@/features/space/data";
import type { SpaceTier } from "@/features/space/schema";
import {
  isSpaceAttributionHidden,
  isSpaceBrandingActive,
} from "@/features/space/utils";
import { scheduleWebhookDispatch } from "@/features/webhook/mutations";
import {
  wallTimeDiffInMinutes,
  wallTimeToInstant,
} from "@/lib/datetime/wall-time";
import { AppError } from "@/lib/errors/app-error";
import { identifyGroup, track } from "@/lib/posthog";
import {
  createGuestIpRateLimitMiddleware,
  createRateLimitMiddleware,
} from "../rate-limit";
import {
  possiblyPublicProcedure,
  privateProcedure,
  publicProcedure,
  requireUserMiddleware,
  router,
  spaceProcedure,
} from "../trpc";
import { invites } from "./polls/invites";
import {
  encodedOptionInput,
  timeZoneInput,
  wallTimeInput,
} from "./polls/schema";

const collapseNewlines = (s: string) => s.replace(/\n{3,}/g, "\n\n");

// A guest's id is a cookie, so the hourly per-user limit resets with a
// cleared cookie. Only about 700 guests create 4 or more polls in a month,
// so a daily cap of 20 per address touches nobody real and leaves room for
// offices and campuses where many guests share one address.
const guestPollCreationIpLimit = createGuestIpRateLimitMiddleware({
  name: "create_poll",
  requests: 20,
  duration: "1 d",
});

// Mirrors the auto-close-polls house-keeping task: an option ends at
// start + duration, with all-day options (duration 0) treated as 24h.
const optionEndsInFuture = (option: { startTime: Date; duration: number }) =>
  option.startTime.getTime() +
    (option.duration === 0 ? 24 * 60 : option.duration) * 60_000 >
  Date.now();

const toOptionSnapshot = (option: {
  id: string;
  startTime: Date;
  duration: number;
}) => ({
  optionId: option.id,
  start: option.startTime.toISOString(),
  duration: option.duration,
});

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

export const polls = router({
  invites,
  make: possiblyPublicProcedure
    .input(
      z.object({
        title: z.string().trim().min(1),
        timeZone: timeZoneInput,
        displayTimeZone: timeZoneInput,
        location: z.string().trim().optional(),
        conferencing: pollConferencingSchema.optional(),
        description: z
          .string()
          .trim()
          .max(MAX_POLL_DESCRIPTION_LENGTH)
          .transform(collapseNewlines)
          .optional(),
        hideParticipants: z.boolean().optional(),
        hideScores: z.boolean().optional(),
        disableComments: z.boolean().optional(),
        allowTentativeVotes: z.boolean().optional(),
        requireParticipantEmail: z.boolean().optional(),
        deadline: z
          .date()
          .refine(
            (date) => date.getTime() > Date.now(),
            "Deadline is in the past",
          )
          .optional(),
        maxParticipantsPerOption: z.number().int().min(1).max(10000).optional(),
        options: z
          .object({
            startDate: wallTimeInput,
            endDate: wallTimeInput.optional(),
          })
          .array()
          .min(1),
      }),
    )
    .use(requireUserMiddleware)
    .use(createRateLimitMiddleware("create_poll", 20, "1 h"))
    .use(guestPollCreationIpLimit)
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

      const moderation = await moderateContent({
        userId: ctx.user.id,
        userEmail: ctx.user.email,
        content: {
          Title: input.title,
          Description: input.description || "",
          Location: input.location || "",
          // The pasted URL goes in with its label so a benign label cannot
          // hide a scam destination from moderation. Only the origin and
          // path: a Zoom join link carries the meeting password in its query.
          Conferencing:
            input.conferencing?.provider === "custom"
              ? `${input.conferencing.label} ${moderatedLinkText(input.conferencing.uri)}`
              : "",
        },
      });

      if (moderation.verdict !== "safe") {
        track(ctx.user, {
          event: "flagged_content",
          properties: {
            action: "create_poll",
            verdict: moderation.verdict,
            reason: moderation.reason,
          },
        });
      }

      if (moderation.verdict === "flagged") {
        return {
          ok: false as const,
          error: { code: "INAPPROPRIATE_CONTENT" as const },
        };
      }

      const title = input.title;
      const location = input.location || undefined;
      const description = input.description || undefined;
      const pollId = nanoid();
      const spaceId = activeSpace?.id;

      // The form blocks this client-side; the check here covers a stale form
      // after the account was disconnected in another tab. Guests can never
      // hold a connection, so they fail the same way. A pasted link needs
      // no account.
      const conferencing = input.conferencing;
      if (conferencing && conferencing.provider !== "custom") {
        const connected = ctx.user.isGuest
          ? []
          : await getConnectedConferencingProviders(ctx.user.id);
        if (!connected.includes(conferencing.provider)) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Conferencing provider is not connected",
          });
        }
      }

      const createdTimes = toCreatedPollTimes({
        options: input.options,
        timeZone: input.timeZone,
        displayTimeZone: input.displayTimeZone,
      });
      if (!createdTimes) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "A time poll needs a time zone",
        });
      }
      const {
        kind,
        timeZone,
        displayTimeZone,
        options: optionsData,
      } = createdTimes;

      const poll = await prisma
        .$transaction(async (tx) => {
          await assertOpenPollCapacity(tx, {
            userId: ctx.user.id,
            spaceId: spaceId ?? null,
          });

          const poll = await tx.poll.create({
            include: {
              options: {
                select: {
                  id: true,
                },
              },
            },
            data: {
              id: pollId,
              title,
              timeZone,
              displayTimeZone,
              location,
              conferencing,
              description,
              userId: ctx.user.id,
              kind,
              options: {
                createMany: {
                  data: optionsData,
                },
              },
              hideParticipants: input.hideParticipants,
              disableComments: input.disableComments,
              allowTentativeVotes: input.allowTentativeVotes,
              hideScores: input.hideScores,
              requireParticipantEmail: input.requireParticipantEmail,
              deadline: input.deadline,
              maxParticipantsPerOption: input.maxParticipantsPerOption,
              spaceId,
            },
          });

          await recordPollActivities(tx, [
            {
              pollId,
              type: "poll_created",
              userId: ctx.user.id,
              payload: { title },
            },
          ]);
          scheduleWebhookDispatch({ pollId: pollId });

          return poll;
        })
        .catch((error) => {
          if (error instanceof OpenPollLimitError) {
            return error;
          }
          throw error;
        });

      if (poll instanceof OpenPollLimitError) {
        return {
          ok: false as const,
          error: {
            code: "OPEN_POLL_LIMIT_REACHED" as const,
            usage: poll.usage,
          },
        };
      }

      const pollLink = absoluteUrl(`/polls/${pollId}`);

      const participantLink = shortUrl(`/invite/${pollId}`);

      if (ctx.user.isGuest === false) {
        const user = await prisma.user.findUnique({
          select: { email: true, name: true },
          where: { id: ctx.user.id },
        });

        if (user) {
          after(async () =>
            sendNewPollEmail({
              to: user.email,
              locale: ctx.user.locale ?? undefined,
              branding: await getInstanceBranding(),
              props: {
                title: poll.title,
                name: user.name,
                adminLink: pollLink,
                participantLink,
              },
            }),
          );
        }
      }

      identifyGroup({
        groupType: "poll",
        groupKey: poll.id,
        properties: {
          name: poll.title,
          status: poll.status,
          created_at: poll.createdAt,
          comment_count: 0,
          option_count: poll.options.length,
          has_location: !!location,
          has_description: !!description,
          timezone: input.timeZone,
          muted: poll.muted,
          kind,
        },
      });

      track(ctx.user, {
        event: "poll_create",
        properties: {
          title: poll.title,
          kind,
          source: "web",
          // A property as well as the group: guest events are personless and
          // PostHog drops their group associations.
          pollId: poll.id,
          optionCount: poll.options.length,
          hasLocation: !!location,
          hasConferencing: !!conferencing,
          conferencingProvider: conferencing?.provider ?? null,
          hasDescription: !!description,
          timezone: input.timeZone,
          displayTimeZone,
          disableComments: poll.disableComments,
          allowTentativeVotes: poll.allowTentativeVotes,
          hideParticipants: poll.hideParticipants,
          hideScores: poll.hideScores,
          requireParticipantEmail: poll.requireParticipantEmail,
          isGuest: ctx.user.isGuest,
        },
        groups: {
          poll: poll.id,
          ...(poll.spaceId ? { space: poll.spaceId } : {}),
        },
      });

      return { ok: true as const, data: { id: poll.id } };
    }),
  modify: possiblyPublicProcedure
    .input(
      z.object({
        pollId: z.string(),
        title: z.string().trim().optional(),
        timeZone: timeZoneInput,
        displayTimeZone: timeZoneInput,
        location: z.string().trim().optional(),
        // Omitted leaves it unchanged; null removes it.
        conferencing: pollConferencingSchema.nullable().optional(),
        description: z
          .string()
          .trim()
          .max(MAX_POLL_DESCRIPTION_LENGTH)
          .transform(collapseNewlines)
          .optional(),
        optionsToDelete: z.string().array().optional(),
        optionsToAdd: encodedOptionInput.array().optional(),
        hideParticipants: z.boolean().optional(),
        disableComments: z.boolean().optional(),
        allowTentativeVotes: z.boolean().optional(),
        hideScores: z.boolean().optional(),
        requireParticipantEmail: z.boolean().optional(),
        // null clears the deadline / the cap
        deadline: z.date().nullable().optional(),
        maxParticipantsPerOption: z
          .number()
          .int()
          .min(1)
          .max(10000)
          .nullable()
          .optional(),
      }),
    )
    .use(requireUserMiddleware)
    .use(createRateLimitMiddleware("update_poll", 10, "1 m"))
    .mutation(async ({ input, ctx }) => {
      const pollId = input.pollId;

      if (!(await hasPollAdminAccess(pollId, ctx.user.id))) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You do not have permission to update this poll",
        });
      }

      const current = await prisma.poll.findUnique({
        where: { id: pollId },
        select: { status: true, userId: true, conferencing: true },
      });

      if (!current) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      // The booked event holds its own copy of the poll's details, so an edit
      // after booking would never reach it.
      if (current.status === "scheduled") {
        throw new TRPCError({
          code: "CONFLICT",
          message: "A scheduled poll cannot be edited",
        });
      }

      // The meeting is minted from the owner's account at booking, whoever
      // edits. Checked only when the provider changes, so an unrelated edit
      // still saves after the owner disconnects.
      const conferencing = input.conferencing;
      const priorConferencing = parsePollConferencing(current.conferencing, {
        pollId,
      });
      if (
        conferencing &&
        conferencing.provider !== "custom" &&
        conferencing.provider !== priorConferencing?.provider
      ) {
        const connected = current.userId
          ? await getConnectedConferencingProviders(current.userId)
          : [];
        if (!connected.includes(conferencing.provider)) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Conferencing provider is not connected",
          });
        }
      }

      const moderation = await moderateContent({
        userId: ctx.user.id,
        userEmail: ctx.user.email,
        content: {
          Title: input.title || "",
          Description: input.description || "",
          Location: input.location || "",
          Conferencing:
            conferencing?.provider === "custom"
              ? `${conferencing.label} ${moderatedLinkText(conferencing.uri)}`
              : "",
        },
      });

      if (moderation.verdict !== "safe") {
        track(ctx.user, {
          event: "flagged_content",
          properties: {
            action: "update_poll",
            verdict: moderation.verdict,
            reason: moderation.reason,
          },
        });
      }

      if (moderation.verdict === "flagged") {
        return {
          ok: false as const,
          error: { code: "INAPPROPRIATE_CONTENT" as const },
        };
      }

      // Set inside the transaction: once it commits, a concurrent edit can
      // change the setting before any later read.
      let savedRequireEmail: boolean | undefined;

      await prisma.$transaction(async (tx) => {
        // Lock the poll row for the rest of the transaction. Concurrent edits
        // then queue, so each reads the values the previous one committed and
        // records the right previous value. It is also the lock vote writes
        // take, which the tentative vote check below relies on.
        await tx.$queryRaw`SELECT id FROM polls WHERE id = ${pollId} FOR UPDATE`;

        // Prior persisted values, read before the update so poll_updated is
        // recorded only when a detail or setting actually changes (the edit
        // forms always send some fields, e.g. timeZone on option-only edits).
        const prior = await tx.poll.findUnique({
          where: { id: pollId },
          select: {
            title: true,
            location: true,
            conferencing: true,
            description: true,
            timeZone: true,
            displayTimeZone: true,
            floating: true,
            hideParticipants: true,
            hideScores: true,
            disableComments: true,
            allowTentativeVotes: true,
            requireParticipantEmail: true,
            deadline: true,
            maxParticipantsPerOption: true,
            status: true,
            closedReason: true,
            userId: true,
            spaceId: true,
          },
        });

        if (!prior) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }

        const entryTimeZone = resolveEditEntryTimeZone({
          priorTimeZone: prior.timeZone,
          inputTimeZone: input.timeZone,
        });

        const newOptions =
          input.optionsToAdd?.map((optionValue) => {
            const [start, end] = optionValue.split("/");

            if (end) {
              return {
                startTime: wallTimeToInstant(start, entryTimeZone ?? "UTC"),
                duration: wallTimeDiffInMinutes(start, end),
                pollId,
              };
            } else {
              return {
                startTime: wallTimeToInstant(start, "UTC"),
                duration: 0,
                pollId,
              };
            }
          }) ?? [];

        // Turning the tentative option off would strand votes already cast as
        // "if need be": they stay valid and visible, but their owner could no
        // longer re-save that response, since the vote type is then rejected.
        // Locked only in that direction and only when such votes exist, so a
        // poll whose responses are all yes/no can still be switched, and an
        // organizer who turned it off can always turn it back on.
        if (input.allowTentativeVotes === false && prior.allowTentativeVotes) {
          // The row lock taken above makes a tentative vote committing
          // concurrently either land before this count sees it or wait and
          // then fail its own check.
          const tentativeVoteCount = await tx.vote.count({
            where: { pollId, type: "ifNeedBe" },
          });

          if (tentativeVoteCount > 0) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "Tentative votes cannot be turned off once participants have used them",
            });
          }
        }

        // Reopen an auto-closed poll when new future dates are added. Manually
        // closed polls stay closed — that was the organizer's decision. The
        // transition is conditional so concurrent modifies can't both record
        // a poll_reopened event. An organizer at the active poll limit keeps
        // the edit but not the reopen; reopening by hand explains the limit.
        // The same goes for a poll closed by its deadline when the organizer
        // moves the deadline into the future. New dates do not reopen a poll
        // whose deadline has passed: the cron job would close it again.
        const now = new Date();
        const deadlinePassed = !!prior.deadline && prior.deadline <= now;
        const deadlineExtended =
          deadlinePassed && !!input.deadline && input.deadline > now;
        let reopened = false;
        if (
          (deadlineExtended ||
            (newOptions.some(optionEndsInFuture) && !deadlinePassed)) &&
          prior.status === "closed" &&
          prior.closedReason === "auto" &&
          (!prior.userId ||
            (
              await checkOpenPollCapacity(tx, {
                userId: prior.userId,
                spaceId: prior.spaceId,
              })
            ).ok)
        ) {
          const { count } = await tx.poll.updateMany({
            where: { id: pollId, status: "closed", closedReason: "auto" },
            data: { status: "open", closedReason: null },
          });
          reopened = count === 1;
        }

        // Snapshot before the delete: option_deleted events carry the dates
        // they removed, since the rows are gone once the activity renders.
        const deletedOptions =
          input.optionsToDelete && input.optionsToDelete.length > 0
            ? await tx.option.findMany({
                where: {
                  pollId,
                  id: {
                    in: input.optionsToDelete,
                  },
                },
                select: { id: true, startTime: true, duration: true },
              })
            : [];

        if (deletedOptions.length > 0) {
          await tx.option.deleteMany({
            where: {
              pollId,
              id: {
                in: deletedOptions.map((option) => option.id),
              },
            },
          });
        }

        const addedOptions =
          newOptions.length > 0
            ? await tx.option.createManyAndReturn({
                data: newOptions,
                select: { id: true, startTime: true, duration: true },
              })
            : [];

        const remainingOptions = await tx.option.count({ where: { pollId } });
        if (remainingOptions === 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "A poll must have at least one option",
          });
        }

        const maxDuration = await tx.option.aggregate({
          where: { pollId },
          _max: { duration: true },
        });
        const kind = (maxDuration._max.duration ?? 0) > 0 ? "time" : "date";

        const zones = resolveEditedPollZones({
          kind,
          prior,
          input: {
            timeZone: input.timeZone,
            displayTimeZone: input.displayTimeZone,
          },
        });
        if (!zones) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "A time poll needs a time zone",
          });
        }
        if (zones.endsFloating) {
          // Counted after the option edits above, so only votes that would
          // move to another instant block it. The row lock keeps a vote from
          // committing in between.
          const voteCount = await tx.vote.count({ where: { pollId } });
          if (voteCount > 0) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "A time zone can't be set after votes have been cast",
            });
          }
        }
        const nextTimeZone = zones.timeZone;

        if (kind === "date") {
          const dateOptions = await tx.option.findMany({
            where: { pollId },
            select: { id: true, startTime: true, duration: true },
          });
          for (const fix of getLegacyDateOptionFixes(
            dateOptions,
            prior.timeZone,
          )) {
            await tx.option.update({
              where: { id: fix.id },
              data: { startTime: fix.startTime },
            });
          }
        }

        // Conditional on status so a booking that lands after the check above
        // rolls this edit back instead of it silently missing the event.
        const { count: updated } = await tx.poll.updateMany({
          where: {
            id: pollId,
            status: { not: "scheduled" },
          },
          data: {
            title: input.title,
            location: input.location,
            conferencing: conferencing === null ? Prisma.DbNull : conferencing,
            description: input.description,
            timeZone: zones.timeZone,
            displayTimeZone: zones.displayTimeZone,
            floating: zones.floating,
            hideScores: input.hideScores,
            hideParticipants: input.hideParticipants,
            disableComments: input.disableComments,
            allowTentativeVotes: input.allowTentativeVotes,
            requireParticipantEmail: input.requireParticipantEmail,
            deadline: input.deadline,
            maxParticipantsPerOption: input.maxParticipantsPerOption,
            kind,
          },
        });

        if (updated === 0) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "A scheduled poll cannot be edited",
          });
        }

        // A larger cap frees seats. Removing the cap promotes every waiter;
        // closed or expired polls keep their queue until reopened.
        if (
          reopened ||
          (input.maxParticipantsPerOption !== undefined &&
            prior.maxParticipantsPerOption !== null &&
            (input.maxParticipantsPerOption === null ||
              input.maxParticipantsPerOption > prior.maxParticipantsPerOption))
        ) {
          await promoteWaitlist(tx, pollId);
        }

        const changes = getPollChanges({
          prior: {
            title: prior.title,
            description: prior.description,
            location: prior.location,
            conferencing: parsePollConferencing(prior.conferencing, {
              pollId,
            }),
            timeZone: zones.activity.from,
            hideParticipants: prior.hideParticipants,
            hideScores: prior.hideScores,
            disableComments: prior.disableComments,
            allowTentativeVotes: prior.allowTentativeVotes,
            requireParticipantEmail: prior.requireParticipantEmail,
          },
          next: {
            title: input.title,
            description: input.description,
            location: input.location,
            conferencing,
            timeZone: zones.activity.to,
            hideParticipants: input.hideParticipants,
            hideScores: input.hideScores,
            disableComments: input.disableComments,
            allowTentativeVotes: input.allowTentativeVotes,
            requireParticipantEmail: input.requireParticipantEmail,
          },
        });

        savedRequireEmail = changes.some(
          (change) => change.field === "requireParticipantEmail",
        )
          ? input.requireParticipantEmail
          : undefined;

        await recordPollActivities(tx, [
          ...(deletedOptions.length > 0
            ? [
                {
                  pollId,
                  type: "options_deleted" as const,
                  userId: ctx.user.id,
                  payload: {
                    options: deletedOptions.map(toOptionSnapshot),
                    timeZone: prior.timeZone,
                  },
                },
              ]
            : []),
          ...(addedOptions.length > 0
            ? [
                {
                  pollId,
                  type: "options_added" as const,
                  userId: ctx.user.id,
                  payload: {
                    options: addedOptions.map(toOptionSnapshot),
                    timeZone: nextTimeZone,
                  },
                },
              ]
            : []),
          ...(changes.length > 0
            ? [
                {
                  pollId,
                  type: "poll_updated" as const,
                  userId: ctx.user.id,
                  payload: { changes },
                },
              ]
            : []),
          ...(reopened
            ? [
                {
                  pollId,
                  type: "poll_reopened" as const,
                  userId: ctx.user.id,
                  payload: {},
                },
              ]
            : []),
        ]);
        scheduleWebhookDispatch({ pollId: pollId });
      });

      // Get updated poll data for group update
      const updatedPoll = await prisma.poll.findUnique({
        where: { id: pollId },
        select: {
          title: true,
          status: true,
          kind: true,
          createdAt: true,
          location: true,
          description: true,
          disableComments: true,
          allowTentativeVotes: true,
          requireParticipantEmail: true,
          hideParticipants: true,
          hideScores: true,
          timeZone: true,
          muted: true,
          space: { select: { tier: true } },
          _count: {
            select: {
              participants: true,
              comments: true,
              options: true,
            },
          },
        },
      });

      if (!updatedPoll) {
        throw new TRPCError({
          code: "NOT_FOUND",
        });
      }

      identifyGroup({
        groupType: "poll",
        groupKey: pollId,
        properties: {
          name: updatedPoll.title,
          status: updatedPoll.status,
          kind: updatedPoll.kind,
          created_at: updatedPoll.createdAt,
          comment_count: updatedPoll._count.comments,
          option_count: updatedPoll._count.options,
          has_location: !!updatedPoll.location,
          has_description: !!updatedPoll.description,
          timezone: updatedPoll.timeZone,
          muted: updatedPoll.muted,
        },
      });

      // Track specific poll update events based on what was changed
      const hasDetailsUpdate =
        input.title !== undefined ||
        input.location !== undefined ||
        input.description !== undefined;
      const hasOptionsUpdate =
        (input.optionsToDelete && input.optionsToDelete.length > 0) ||
        (input.optionsToAdd && input.optionsToAdd.length > 0);
      const hasSettingsUpdate =
        input.timeZone !== undefined ||
        input.displayTimeZone !== undefined ||
        input.hideParticipants !== undefined ||
        input.disableComments !== undefined ||
        input.allowTentativeVotes !== undefined ||
        input.hideScores !== undefined ||
        input.requireParticipantEmail !== undefined;

      if (hasDetailsUpdate) {
        track(ctx.user, {
          event: "poll_update_details",
          properties: {
            title: updatedPoll.title,
            has_location: !!updatedPoll.location,
            has_description: !!updatedPoll.description,
            is_guest: ctx.user.isGuest,
          },
          groups: {
            poll: pollId,
          },
        });
      }

      if (hasOptionsUpdate) {
        track(ctx.user, {
          event: "poll_update_options",
          properties: {
            option_count: updatedPoll._count.options,
          },
          groups: {
            poll: pollId,
          },
        });
      }

      if (hasSettingsUpdate) {
        track(ctx.user, {
          event: "poll_update_settings",
          properties: {
            disable_comments: !!updatedPoll.disableComments,
            allow_tentative_votes: !!updatedPoll.allowTentativeVotes,
            hide_participants: !!updatedPoll.hideParticipants,
            hide_scores: !!updatedPoll.hideScores,
            require_participant_email: !!updatedPoll.requireParticipantEmail,
          },
          groups: {
            poll: pollId,
          },
        });
      }

      if (savedRequireEmail !== undefined) {
        track(ctx.user, {
          event: "poll_settings:require_email_change",
          properties: {
            poll_id: pollId,
            value: savedRequireEmail,
            tier: updatedPoll.space?.tier,
          },
          groups: {
            poll: pollId,
          },
        });
      }

      return { ok: true as const };
    }),
  markAsDeleted: possiblyPublicProcedure
    .input(
      z.object({
        pollId: z.string(),
      }),
    )
    .use(requireUserMiddleware)
    .mutation(async ({ input: { pollId }, ctx }) => {
      const hasAccess = await hasPollAdminAccess(pollId, ctx.user.id);

      if (!hasAccess) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You are not allowed to mark this poll as deleted",
        });
      }

      await prisma.$transaction(async (tx) => {
        // Guarded so a repeated delete records one transition, not two.
        const { count } = await tx.poll.updateMany({
          where: { id: pollId, deleted: false },
          data: { deleted: true, deletedAt: new Date() },
        });
        if (count === 0) {
          return;
        }
        await recordPollActivities(tx, [
          {
            pollId,
            type: "poll_deleted",
            userId: ctx.user.id,
            payload: {},
          },
        ]);
        scheduleWebhookDispatch({ pollId: pollId });
      });

      // Track poll deletion analytics
      track(ctx.user, {
        event: "poll_delete",
        groups: {
          poll: pollId,
        },
      });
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

      const refusal = await prisma.$transaction(async (tx) => {
        // Row lock before the capacity check's advisory lock, the order
        // modify takes them in, so the two can't deadlock.
        await tx.$queryRaw`SELECT id FROM polls WHERE id = ${input.pollId} FOR UPDATE`;

        // The slot belongs to the poll's organizer, who may not be the
        // member reopening it.
        const target = await tx.poll.findUnique({
          where: { id: input.pollId },
          select: { status: true, userId: true, spaceId: true },
        });

        if (
          target?.userId &&
          target.status !== "open" &&
          target.status !== "scheduled"
        ) {
          const capacity = await checkOpenPollCapacity(tx, {
            userId: target.userId,
            spaceId: target.spaceId,
          });
          if (!capacity.ok) {
            return capacity.usage;
          }
        }

        // Conditional transition: only the call that actually flips the
        // status appends a lifecycle event, so repeated or concurrent calls
        // can't record a reopen that didn't happen. Scheduling is final: the
        // booked event has already gone out to attendees.
        const { count } = await tx.poll.updateMany({
          where: {
            id: input.pollId,
            status: { notIn: ["open", "scheduled"] },
          },
          data: {
            status: "open",
            closedReason: null,
          },
        });

        if (count === 0) {
          const current = await tx.poll.findUnique({
            where: { id: input.pollId },
            select: { status: true },
          });
          if (current?.status === "scheduled") {
            throw new TRPCError({
              code: "CONFLICT",
              message: "A scheduled poll cannot be reopened",
            });
          }
          return null;
        }

        await promoteWaitlist(tx, input.pollId);

        const poll = await tx.poll.findUnique({
          where: {
            id: input.pollId,
          },
          select: { scheduledEventId: true },
        });

        if (poll?.scheduledEventId) {
          await tx.scheduledEvent.delete({
            where: {
              id: poll.scheduledEventId,
            },
          });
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
        return null;
      });

      if (refusal) {
        return {
          ok: false as const,
          error: { code: "OPEN_POLL_LIMIT_REACHED" as const, usage: refusal },
        };
      }

      track(ctx.user, {
        event: "poll_reopen",
        groups: {
          poll: input.pollId,
        },
      });

      return { ok: true as const };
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
