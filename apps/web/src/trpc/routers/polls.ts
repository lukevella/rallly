import { prisma } from "@rallly/database";
import { shortUrl } from "@rallly/utils/absolute-url";
import { TRPCError } from "@trpc/server";
import { Effect } from "effect";
import { after } from "next/server";
import * as z from "zod";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { canUserManagePoll, hasPollAdminAccess } from "@/features/poll/data";
import {
  createPollAsUser,
  limitPollCreation,
  limitPollUpdate,
  sendPollCreatedEmail,
  updatePollAsUser,
} from "@/features/poll/mutations";
import { createPollSchema, updatePollSchema } from "@/features/poll/schema";
import { getActiveSpaceForUser } from "@/features/space/data";
import {
  isSpaceAttributionHidden,
  isSpaceBrandingActive,
} from "@/features/space/utils";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import {
  possiblyPublicProcedure,
  publicProcedure,
  requireUserMiddleware,
  router,
} from "../trpc";
import { invites } from "./polls/invites";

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

// The mutations' tagged refusals, as the AppErrors they threw before they
// moved to Effect, so withLegacyErrors keeps answering them the same way.
const pollNotFound = () =>
  Effect.fail(new AppError({ code: "NOT_FOUND", message: "Poll not found" }));
const conferencingNotConnected = () =>
  Effect.fail(
    new AppError({
      code: "CONFERENCING_NOT_CONNECTED",
      message: "Conferencing provider is not connected",
    }),
  );
const pollRateLimited = () =>
  Effect.fail(
    new AppError({
      code: "TOO_MANY_REQUESTS",
      message: "You are making too many requests.",
    }),
  );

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
        runEffect(
          limitPollCreation({
            userId: ctx.user.id,
            isGuest: ctx.user.isGuest,
            ip: ctx.ip,
            event: ctx.event,
          }).pipe(Effect.catchTag("PollRateLimitedError", pollRateLimited)),
        ),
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
        runEffect(
          createPollAsUser({
            user: ctx.user,
            spaceId: activeSpace?.id ?? null,
            input,
          }).pipe(
            Effect.catchTag(
              "ConferencingNotConnectedError",
              conferencingNotConnected,
            ),
          ),
        ),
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
          runEffect(
            sendPollCreatedEmail({
              userId,
              locale,
              pollId: result.data.id,
              title: result.title,
            }),
          ),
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
        runEffect(
          limitPollUpdate({ userId: ctx.user.id, event: ctx.event }).pipe(
            Effect.catchTag("PollRateLimitedError", pollRateLimited),
          ),
        ),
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
        runEffect(
          updatePollAsUser({ user: ctx.user, input }).pipe(
            Effect.catchTags({
              PollNotFoundError: pollNotFound,
              ConferencingNotConnectedError: conferencingNotConnected,
            }),
          ),
        ),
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
});
