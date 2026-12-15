import { TRPCError } from "@trpc/server";
import * as z from "zod";
import { hasPollAdminAccess } from "@/features/poll/data";
import { INVITEE_QUERY_MAX_LENGTH } from "@/features/poll/invite/constants";
import {
  listContactGroupInvitees,
  listInviteSuggestions,
  listPollInvites,
} from "@/features/poll/invite/data";
import type { PollInviteListItem } from "@/features/poll/invite/types";
import { toPollInviteListItem } from "@/features/poll/invite/utils";
import { escapeLikePattern } from "@/lib/utils/escape-like-pattern";
import { privateProcedure, router } from "../../trpc";

export const invites = router({
  list: privateProcedure
    .input(z.object({ pollId: z.string() }))
    .query(async ({ ctx, input }): Promise<PollInviteListItem[]> => {
      if (!(await hasPollAdminAccess(input.pollId, ctx.user.id))) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Poll not found" });
      }

      const invites = await listPollInvites({ pollId: input.pollId });

      return invites.map((invite) =>
        toPollInviteListItem({ pollId: input.pollId, invite }),
      );
    }),
  // People and contact groups to suggest when inviting to this poll.
  suggestions: privateProcedure
    .input(
      z.object({
        pollId: z.string(),
        query: z.string().trim().max(INVITEE_QUERY_MAX_LENGTH),
      }),
    )
    .query(async ({ ctx, input }) => {
      if (!(await hasPollAdminAccess(input.pollId, ctx.user.id))) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Poll not found" });
      }

      return listInviteSuggestions({
        pollId: input.pollId,
        user: { id: ctx.user.id, email: ctx.user.email },
        query: escapeLikePattern(input.query) || undefined,
      });
    }),
  // Who picking a contact group adds to the list. Null when it is gone.
  groupInvitees: privateProcedure
    .input(z.object({ pollId: z.string(), groupId: z.string() }))
    .query(async ({ ctx, input }) => {
      if (!(await hasPollAdminAccess(input.pollId, ctx.user.id))) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Poll not found" });
      }

      return listContactGroupInvitees({
        pollId: input.pollId,
        groupId: input.groupId,
        userId: ctx.user.id,
      });
    }),
});
