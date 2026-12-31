import { prisma } from "@rallly/database";
import { shareUrl } from "@rallly/utils/absolute-url";
import { TRPCError } from "@trpc/server";
import * as z from "zod";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { canUserManagePoll } from "@/features/poll/data";
import { currentPollEvent } from "@/features/scheduled-event/utils";
import {
  isSpaceAttributionHidden,
  isSpaceBrandingActive,
} from "@/features/space/utils";
import { publicProcedure, router } from "../trpc";
import { invites } from "./polls/invites";

export const polls = router({
  invites,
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
          events: {
            ...currentPollEvent,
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
      const inviteLink = shareUrl(`/invite/${res.id}`);

      const canManage = ctx.user
        ? await canUserManagePoll(ctx.user, res)
        : false;

      const [bookedEvent] = res.events;
      const event = bookedEvent
        ? {
            id: bookedEvent.id,
            start: bookedEvent.start,
            duration: bookedEvent.allDay
              ? 0
              : Math.trunc(
                  (bookedEvent.end.getTime() - bookedEvent.start.getTime()) /
                    60_000,
                ),
            status: bookedEvent.status,
          }
        : null;

      const { spaceBrandingAllowed, spaceAttributionConfigurable } =
        await getInstancePolicy();
      const brandingActive = res.space
        ? isSpaceBrandingActive({ ...res.space, spaceBrandingAllowed })
        : false;

      // `event` above is the shape clients read; the raw row would be a
      // second copy of the same booking in a public payload.
      const { events: _events, ...pollFields } = res;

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
