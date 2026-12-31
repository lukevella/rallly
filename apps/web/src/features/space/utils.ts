import type {
  SpaceMemberRole as PrismaSpaceMemberRole,
  SpaceTier as PrismaSpaceTier,
} from "@rallly/database";
import { sendsParticipantEmail } from "@/emails/participants";
import { resolveSpaceTier } from "@/features/billing/utils";
import type { InstancePolicy } from "@/features/instance-policy/types";
import type { Industry } from "@/features/space/constants";
import {
  industryDomainRules,
  industryKeywordRules,
} from "@/features/space/constants";
import type { MemberRole, SpaceTier } from "@/features/space/schema";
import type {
  AuthorizedSpaceId,
  SpaceContentScope,
  SpaceDTO,
} from "@/features/space/types";

export const toDBRole = (role: MemberRole): PrismaSpaceMemberRole => {
  switch (role) {
    case "member":
      return "MEMBER";
    case "admin":
      return "ADMIN";
  }
};

export const fromDBRole = (role: PrismaSpaceMemberRole): MemberRole => {
  switch (role) {
    case "MEMBER":
      return "member";
    case "ADMIN":
      return "admin";
  }
};

/**
 * Whether members see each other's content. Coerced at read time: migrations
 * are shared with cloud, so the column cannot be backfilled per deployment.
 * Every reader of `shared` must go through this rather than the row.
 */
export function isSpaceShared({
  space,
  policy,
}: {
  space: { shared: boolean };
  policy: Pick<InstancePolicy, "spacesAlwaysShared">;
}) {
  return policy.spacesAlwaysShared || space.shared;
}

export function createSpaceDTO({
  space,
  policy,
}: {
  space: {
    id: string;
    ownerId: string;
    name: string;
    role: PrismaSpaceMemberRole;
    image?: string | null;
    tier: PrismaSpaceTier;
    primaryColor?: string | null;
    showBranding: boolean;
    hideAttribution: boolean;
    selfManagedParticipantEmails: boolean;
    shared: boolean;
    memberCount: number;
    seatCount: number;
    subscriptionPastDue?: boolean;
  };
  policy: Pick<InstancePolicy, "spacesAlwaysShared">;
}): SpaceDTO {
  return {
    id: space.id as AuthorizedSpaceId,
    name: space.name,
    ownerId: space.ownerId,
    tier: resolveSpaceTier(space.tier),
    role: fromDBRole(space.role),
    shared: isSpaceShared({ space, policy }),
    memberCount: space.memberCount,
    seatCount: space.seatCount,
    image: space.image ?? undefined,
    primaryColor: space.primaryColor ?? undefined,
    showBranding: space.showBranding,
    hideAttribution: space.hideAttribution,
    sendsParticipantEmails: sendsParticipantEmail("event_cancellation", space),
    subscriptionPastDue: space.subscriptionPastDue ?? false,
  };
}

/**
 * Whether a space's stored colour and logo are applied wherever the space is
 * shown (app chrome, poll pages, emails). Custom branding is a paid feature:
 * the setting may stay on after a downgrade so it comes back on upgrade, but
 * the stored values must not render until then. Accepts the stored tier;
 * resolving is idempotent, so an already resolved DTO tier is fine too.
 */
export function isSpaceBrandingActive({
  tier,
  showBranding,
  spaceBrandingAllowed,
}: {
  tier: SpaceTier;
  showBranding: boolean;
  spaceBrandingAllowed: boolean;
}) {
  return (
    spaceBrandingAllowed && showBranding && resolveSpaceTier(tier) === "pro"
  );
}

/**
 * Whether the "Powered by" credit is dropped from a space's polls and emails.
 * Same shape as branding: paid, and the stored setting survives a downgrade
 * without taking effect until the space is pro again.
 */
export function isSpaceAttributionHidden({
  tier,
  hideAttribution,
  spaceAttributionConfigurable,
}: {
  tier: SpaceTier;
  hideAttribution: boolean;
  spaceAttributionConfigurable: boolean;
}) {
  return (
    spaceAttributionConfigurable &&
    hideAttribution &&
    resolveSpaceTier(tier) === "pro"
  );
}

/**
 * The visibility scope space-scoped content reads must apply for this
 * member. One rule for all content types and all roles: in an unshared
 * space, reads are restricted to what the member created themselves —
 * visibility is a property of the space, while roles only grant
 * administrative capabilities (members, billing). Admins can still reach
 * everything by making the space shared, which every member can see on
 * the members page. Content nobody is assigned to is the exception: nobody
 * could reach it otherwise, so admins can.
 */
export function createSpaceContentScope({
  space,
  userId,
}: {
  space: Pick<SpaceDTO, "id" | "shared" | "role">;
  userId: string;
}): SpaceContentScope {
  return space.shared
    ? { spaceId: space.id }
    : {
        spaceId: space.id,
        createdBy: userId,
        ...(space.role === "admin" && { managesUnassigned: true }),
      };
}

/**
 * Guess a work space's sector from the owner's email domain and the
 * organization name. Domain first — a .edu address outranks any word in a
 * name — then whole-word keywords against the name. Returns undefined when
 * nothing matches: the field has no default, the user picks.
 *
 * The guess is only ever a prefill. What gets stored is what the user
 * confirms, and both values are reported to PostHog so the classifier's
 * accuracy stays measurable.
 */
export function inferIndustry({
  email,
  organizationName,
}: {
  email?: string | null;
  organizationName?: string | null;
}): Industry | undefined {
  const domain = email?.trim().toLowerCase().split("@")[1];

  if (domain) {
    // The suffix has to match end-to-end, with at least one label in front of
    // it. Matching labels individually is what let anyone claim a sector by
    // registering around one: "attacker.edu.com" and "foo.edu.attacker.com"
    // both contain the label "edu" while ending in ".com". Requiring a label
    // before the suffix also stops a bare "edu" host from matching itself.
    for (const rule of industryDomainRules) {
      if (rule.suffixes.some((suffix) => domain.endsWith(`.${suffix}`))) {
        return rule.industry;
      }
    }
  }

  const words = organizationName
    ?.toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  if (words?.length) {
    const wordSet = new Set(words);

    for (const rule of industryKeywordRules) {
      if (rule.keywords.some((keyword) => wordSet.has(keyword))) {
        return rule.industry;
      }
    }
  }

  return undefined;
}
