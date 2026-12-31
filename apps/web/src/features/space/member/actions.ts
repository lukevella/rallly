"use server";

import { subject } from "@casl/ability";
import { Effect } from "effect";
import { refresh } from "next/cache";
import { defineAbilityForSpace } from "@/features/space/ability";
import { getActiveSpaceForUser, getMember } from "@/features/space/data";
import { defineAbilityForMember } from "@/features/space/member/ability";
import { getInvite } from "@/features/space/member/data";
import {
  acceptInvite,
  cancelInvite,
  changeMemberRole,
  inviteMember,
  removeMember,
} from "@/features/space/member/mutations";
import {
  acceptInviteSchema,
  cancelInviteSchema,
  changeMemberRoleSchema,
  inviteMemberSchema,
  removeMemberSchema,
} from "@/features/space/member/schema";
import { getDeviceTimeZone } from "@/lib/datetime/server";
import { normalizeTimeZone } from "@/lib/datetime/utils";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { identifyGroup, track } from "@/lib/posthog";
import { authActionClient } from "@/lib/safe-action/server";

async function requireActiveSpace(user: { id: string }) {
  const space = await getActiveSpaceForUser(user.id);

  if (!space) {
    throw new AppError({
      code: "NOT_FOUND",
      message: "No active space found",
    });
  }

  return space;
}

export const inviteMemberAction = authActionClient
  .metadata({ actionName: "invite_member" })
  .inputSchema(inviteMemberSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireActiveSpace(ctx.user);

    if (defineAbilityForSpace(space).cannot("invite", "Member")) {
      throw new AppError({
        code: "PAYMENT_REQUIRED",
        message: "You need a Pro subscription to invite members to this space",
      });
    }

    const ability = defineAbilityForMember({ user: ctx.user, space });

    if (ability.cannot("create", "SpaceMemberInvite")) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You do not have permission to invite members to this space",
      });
    }

    // Every refusal is an outcome the invite dialog explains.
    const result = await runEffect(
      inviteMember({
        spaceId: space.id,
        spaceName: space.name,
        email: parsedInput.email,
        role: parsedInput.role,
        inviter: {
          id: ctx.user.id,
          name: ctx.user.name,
          locale: ctx.user.locale,
        },
      }).pipe(
        Effect.map(({ code }) => ({ ok: true, code }) as const),
        Effect.catchTags({
          AlreadyMemberError: () =>
            Effect.succeed({ ok: false, reason: "ALREADY_MEMBER" } as const),
          InvitePendingError: () =>
            Effect.succeed({ ok: false, reason: "INVITE_PENDING" } as const),
          NotEnoughSeatsError: () =>
            Effect.succeed({ ok: false, reason: "NOT_ENOUGH_SEATS" } as const),
          InviteEmailFailedError: () =>
            Effect.succeed({ ok: false, reason: "INVITE_FAILED" } as const),
        }),
      ),
    );

    if (result.ok && result.code === "INVITE_SENT") {
      track(ctx.user, {
        event: "space_member_invite",
        properties: {
          role: parsedInput.role,
        },
        groups: {
          space: space.id,
        },
      });
    }

    return result;
  });

export const acceptInviteAction = authActionClient
  .metadata({ actionName: "accept_invite" })
  .inputSchema(acceptInviteSchema)
  .action(async ({ ctx, parsedInput }) => {
    // Authorized by the invite row matching the signed-in user's email,
    // not by space membership — resolved inside the mutation.
    const result = await runEffect(
      acceptInvite({
        spaceId: parsedInput.spaceId,
        user: { id: ctx.user.id, email: ctx.user.email },
      }).pipe(
        Effect.map(({ memberCount }) => ({ ok: true, memberCount }) as const),
        Effect.catchTags({
          InviteNotFoundError: () =>
            Effect.succeed({ ok: false, reason: "INVITE_NOT_FOUND" } as const),
          NotEnoughSeatsError: () =>
            Effect.succeed({ ok: false, reason: "NOT_ENOUGH_SEATS" } as const),
        }),
      ),
    );

    if (result.ok) {
      identifyGroup({
        groupType: "space",
        groupKey: parsedInput.spaceId,
        properties: {
          member_count: result.memberCount,
        },
      });

      track(ctx.user, {
        event: "space_member_join",
        properties: {
          member_count: result.memberCount,
        },
        groups: {
          space: parsedInput.spaceId,
        },
      });
    } else {
      // The invite was withdrawn or the seats ran out since the page loaded.
      refresh();
    }

    return result;
  });

export const cancelInviteAction = authActionClient
  .metadata({ actionName: "cancel_invite" })
  .inputSchema(cancelInviteSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireActiveSpace(ctx.user);

    const invite = await getInvite(parsedInput.inviteId);

    if (!invite) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "Invite not found",
      });
    }

    if (invite.spaceId !== space.id) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You do not have access to this invite",
      });
    }

    const ability = defineAbilityForMember({ user: ctx.user, space });

    if (ability.cannot("delete", "SpaceMemberInvite")) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You do not have permission to cancel invites",
      });
    }

    await runEffect(cancelInvite({ inviteId: parsedInput.inviteId }));
  });

export const removeMemberAction = authActionClient
  .metadata({ actionName: "remove_member" })
  .inputSchema(removeMemberSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireActiveSpace(ctx.user);

    const member = await getMember(parsedInput.memberId);

    if (!member) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "Member not found",
      });
    }

    if (member.isOwner) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "The space owner cannot be removed",
      });
    }

    const ability = defineAbilityForMember({ user: ctx.user, space });

    if (ability.cannot("delete", subject("SpaceMember", member))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You do not have permission to remove members from this space",
      });
    }

    let content:
      | { reassignToUserId: string }
      | { unassign: true }
      | { delete: true };

    if ("reassignTo" in parsedInput.content) {
      const recipient = await getMember(parsedInput.content.reassignTo);

      if (
        !recipient ||
        recipient.spaceId !== space.id ||
        recipient.id === member.id
      ) {
        throw new AppError({
          code: "NOT_FOUND",
          message: "The recipient must be a member of this space",
        });
      }

      content = { reassignToUserId: recipient.userId };
    } else {
      content = parsedInput.content;
    }

    const timeZone =
      (await getDeviceTimeZone()) ??
      normalizeTimeZone(ctx.user.timeZone) ??
      "UTC";

    // The recipient left between page load and submit: the dialog says so.
    const result = await runEffect(
      removeMember({
        memberId: parsedInput.memberId,
        actor: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email },
        content,
        timeZone,
      }).pipe(
        Effect.map(
          ({ removedUserId, memberCount }) =>
            ({ ok: true, removedUserId, memberCount }) as const,
        ),
        Effect.catchTag("RecipientNotAvailableError", () =>
          Effect.succeed({
            ok: false,
            reason: "RECIPIENT_NOT_AVAILABLE",
          } as const),
        ),
      ),
    );

    if (!result.ok) {
      return result;
    }

    const { removedUserId, memberCount } = result;

    identifyGroup({
      groupType: "space",
      groupKey: member.spaceId,
      properties: {
        member_count: memberCount,
      },
    });

    track(ctx.user, {
      event: "space_member_remove",
      properties: {
        member_count: memberCount,
        deleted_member_user_id: removedUserId,
        content_outcome:
          "delete" in content
            ? "delete"
            : "unassign" in content
              ? "unassign"
              : "reassign",
      },
      groups: {
        space: member.spaceId,
      },
    });

    return result;
  });

export const changeMemberRoleAction = authActionClient
  .metadata({ actionName: "change_member_role" })
  .inputSchema(changeMemberRoleSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireActiveSpace(ctx.user);

    const member = await getMember(parsedInput.memberId);

    if (!member) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "Member not found",
      });
    }

    if (member.isOwner) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "The space owner's role cannot be changed",
      });
    }

    const ability = defineAbilityForMember({ user: ctx.user, space });

    if (ability.cannot("update", subject("SpaceMember", member))) {
      throw new AppError({
        code: "FORBIDDEN",
        message:
          "You do not have permission to change member roles in this space",
      });
    }

    await runEffect(
      changeMemberRole({
        memberId: parsedInput.memberId,
        role: parsedInput.role,
      }),
    );
  });
