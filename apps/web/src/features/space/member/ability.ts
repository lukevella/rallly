import type { PureAbility } from "@casl/ability";
import { AbilityBuilder } from "@casl/ability";
import type { PrismaQuery, Subjects } from "@casl/prisma";
import { createPrismaAbility } from "@casl/prisma";
import type { MemberDTO } from "@/features/space/member/types";
import type { MemberRole } from "@/features/space/schema";

export type MemberAbilityContext = {
  user: { id: string };
  space: {
    id: string;
    ownerId: string;
    role: MemberRole;
    /** Whether members work together. Without it, they only see their own. */
    shared?: boolean;
  };
};

type Action =
  | "assign"
  | "cancel"
  | "create"
  | "read"
  | "update"
  | "delete"
  | "manage";
type Subject = Subjects<{
  Poll: {
    spaceId: string | null;
    userId: string | null;
  };
  EventType: {
    spaceId: string;
    hostId: string | null;
  };
  ScheduledEvent: {
    spaceId: string;
    userId: string | null;
  };
  SpaceMember: MemberDTO;
  SpaceMemberInvite: {
    spaceId: string;
  };
  Subscription: {
    spaceId: string;
  };
  Space: {
    id: string;
    ownerId: string;
  };
  Billing: Record<string, never>;
}>;

export type MemberAbility = PureAbility<[Action, Subject], PrismaQuery>;

export function defineAbilityForMember(ctx?: MemberAbilityContext) {
  const builder = new AbilityBuilder<MemberAbility>(createPrismaAbility);

  if (!ctx) {
    return builder.build();
  }

  switch (ctx.space.role) {
    case "admin":
      defineSpaceAdminRules(builder, ctx);
      break;
    default:
      defineSpaceMemberRules(builder, ctx);
      break;
  }

  const isOwner = ctx.space.ownerId === ctx.user.id;

  if (isOwner) {
    builder.can("delete", "Space", {
      ownerId: ctx.user.id,
    });
    builder.can("manage", "Billing");
  }

  return builder.build();
}

function defineSpaceMemberRules(
  builder: AbilityBuilder<MemberAbility>,
  { user, space }: MemberAbilityContext,
) {
  const { can } = builder;

  can("read", "ScheduledEvent", {
    spaceId: space.id,
  });

  can("cancel", "ScheduledEvent", {
    spaceId: space.id,
    userId: user.id,
  });
}

function defineSpaceAdminRules(
  builder: AbilityBuilder<MemberAbility>,
  ctx: MemberAbilityContext,
) {
  const { can, cannot } = builder;

  // Can do everything a member can do
  defineSpaceMemberRules(builder, ctx);

  can("read", "Subscription", {
    spaceId: ctx.space.id,
  });
  if (ctx.space.shared) {
    can("assign", ["Poll", "EventType", "ScheduledEvent"], {
      spaceId: ctx.space.id,
    });
  } else {
    // Only what they can open: their own, and what nobody is assigned to
    for (const ownerId of [ctx.user.id, null]) {
      can("assign", ["Poll", "ScheduledEvent"], {
        spaceId: ctx.space.id,
        userId: ownerId,
      });
      can("assign", "EventType", { spaceId: ctx.space.id, hostId: ownerId });
    }
  }
  // Nobody else can cancel an event without a host
  can("cancel", "ScheduledEvent", { spaceId: ctx.space.id, userId: null });
  can("update", "Space", { id: ctx.space.id });
  can(["create", "delete"], "SpaceMemberInvite");
  can(["update", "delete"], "SpaceMember", { spaceId: ctx.space.id });
  cannot(["delete", "update"], "SpaceMember", {
    userId: ctx.user.id,
  });
  cannot(["delete", "update"], "SpaceMember", {
    userId: ctx.space.ownerId,
  });
}
