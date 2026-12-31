"use server";

import { subject } from "@casl/ability";
import { prisma } from "@rallly/database";
import { Effect } from "effect";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { createMiddleware } from "next-safe-action";
import * as z from "zod";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { spaceIconAssetProfile } from "@/features/space/constants";
import { getActiveSpaceForUser } from "@/features/space/data";
import { defineAbilityForMember } from "@/features/space/member/ability";
import { setActiveSpace } from "@/features/space/member/mutations";
import {
  createSpace,
  deleteSpace,
  leaveSpace,
  updateSpace,
  updateSpaceHideAttribution,
  updateSpaceImage,
  updateSpaceShared,
  updateSpaceShowBranding,
} from "@/features/space/mutations";
import {
  createSpaceSchema,
  spaceImageUploadSchema,
  updateSpaceHideAttributionSchema,
  updateSpaceImageSchema,
  updateSpaceSchema,
  updateSpaceSharedSchema,
  updateSpaceShowBrandingSchema,
} from "@/features/space/schema";
import { getDeviceTimeZone } from "@/lib/datetime/server";
import { normalizeTimeZone } from "@/lib/datetime/utils";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { identifyGroup, track } from "@/lib/posthog";
import {
  authActionClient,
  createRateLimitMiddleware,
} from "@/lib/safe-action/server";
import {
  assertAssetKey,
  createAssetUploadUrl,
} from "@/lib/storage/asset-upload";

// Resolves the actor's active space, verifies they can update it, and
// injects it into ctx as `space`.
const spaceUpdateAbilityMiddleware = createMiddleware<{
  ctx: { user: { id: string } };
}>().define(async ({ ctx, next }) => {
  const space = await getActiveSpaceForUser(ctx.user.id);

  if (!space) {
    throw new AppError({
      code: "NOT_FOUND",
      message: "No active space found",
    });
  }

  const ability = defineAbilityForMember({ user: ctx.user, space });

  if (ability.cannot("update", subject("Space", space))) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "You do not have permission to update this space",
    });
  }

  return next({ ctx: { space } });
});

async function leaveSpaceAndTrack({
  user,
  spaceId,
}: {
  user: { id: string; isGuest: boolean; timeZone?: string | null };
  spaceId: string;
}) {
  const timeZone =
    (await getDeviceTimeZone()) ?? normalizeTimeZone(user.timeZone) ?? "UTC";

  // Every refusal is a state the UI does not offer the action in, so all of
  // them go to the safe-action error handler.
  const { memberCount } = await runEffect(
    leaveSpace({ userId: user.id, spaceId, timeZone }).pipe(
      Effect.catchTags({
        SpaceNotFoundError: () =>
          Effect.fail(
            new AppError({ code: "NOT_FOUND", message: "Space not found" }),
          ),
        SpaceOwnerCannotLeaveError: () =>
          Effect.fail(
            new AppError({
              code: "FORBIDDEN",
              message:
                "Space owners cannot leave their space. Transfer ownership first.",
            }),
          ),
        NotSpaceMemberError: () =>
          Effect.fail(
            new AppError({
              code: "NOT_FOUND",
              message: "You are not a member of this space",
            }),
          ),
        LastSpaceError: () =>
          Effect.fail(
            new AppError({
              code: "FORBIDDEN",
              message: "Cannot leave your last remaining space",
            }),
          ),
      }),
    ),
  );

  identifyGroup({
    groupType: "space",
    groupKey: spaceId,
    properties: {
      member_count: memberCount,
    },
  });

  track(user, {
    event: "space_member_leave",
    properties: {
      member_count: memberCount,
    },
    groups: {
      space: spaceId,
    },
  });

  refresh();
}

export const leaveActiveSpaceAction = authActionClient
  .metadata({ actionName: "leave_active_space" })
  .action(async ({ ctx }) => {
    const space = await getActiveSpaceForUser(ctx.user.id);

    if (!space) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "No active space found",
      });
    }

    await leaveSpaceAndTrack({ user: ctx.user, spaceId: space.id });
  });

export const leaveSpaceAction = authActionClient
  .metadata({ actionName: "leave_space" })
  .inputSchema(z.object({ spaceId: z.string() }))
  .action(async ({ ctx, parsedInput }) => {
    await leaveSpaceAndTrack({ user: ctx.user, spaceId: parsedInput.spaceId });
  });

export const setActiveSpaceAction = authActionClient
  .metadata({ actionName: "set_active_space" })
  .inputSchema(
    z.object({
      spaceId: z.string(),
      redirectTo: z.literal("/polls").optional(),
    }),
  )
  .action(async ({ ctx, parsedInput }) => {
    const updated = await runEffect(
      setActiveSpace({
        userId: ctx.user.id,
        spaceId: parsedInput.spaceId,
      }),
    );

    if (!updated) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "Space not found",
      });
    }

    track(ctx.user, {
      event: "space_set_active",
      properties: {
        space_id: parsedInput.spaceId,
      },
      groups: {
        space: parsedInput.spaceId,
      },
    });

    // Before the redirect, which throws: pages of the previous space must not
    // stay in the browser's router cache.
    refresh();

    if (parsedInput.redirectTo) {
      redirect(parsedInput.redirectTo);
    }
  });

export const createSpaceAction = authActionClient
  .metadata({ actionName: "create_space" })
  .use(createRateLimitMiddleware({ requests: 5, duration: "1 m", by: "user" }))
  .inputSchema(createSpaceSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await runEffect(
      createSpace({
        name: parsedInput.name,
        ownerId: ctx.user.id,
      }),
    );

    identifyGroup({
      groupType: "space",
      groupKey: space.id,
      properties: {
        name: space.name,
        member_count: 1,
        seat_count: 1,
        tier: space.tier,
      },
    });

    track(ctx.user, {
      event: "space_create",
      properties: {
        space_name: space.name,
      },
      groups: {
        space: space.id,
      },
    });

    refresh();

    return space;
  });

export const deleteSpaceAction = authActionClient
  .metadata({ actionName: "delete_space" })
  .action(async ({ ctx }) => {
    const space = await getActiveSpaceForUser(ctx.user.id);

    if (!space) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "No active space found",
      });
    }

    const ability = defineAbilityForMember({ user: ctx.user, space });

    if (ability.cannot("delete", subject("Space", space))) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "You do not have permission to delete this space",
      });
    }

    const activeSubscriptionCount = await prisma.subscription.count({
      where: { spaceId: space.id, active: true },
    });

    if (activeSubscriptionCount > 0) {
      throw new AppError({
        code: "FORBIDDEN",
        message:
          "Cannot delete space with an active subscription. Please cancel the subscription first.",
      });
    }

    await runEffect(deleteSpace({ spaceId: space.id }));

    track(ctx.user, {
      event: "space_delete",
      properties: {
        space_id: space.id,
      },
      groups: {
        space: space.id,
      },
    });

    refresh();
  });

export const updateSpaceAction = authActionClient
  .metadata({ actionName: "update_space" })
  .use(spaceUpdateAbilityMiddleware)
  .inputSchema(updateSpaceSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = ctx;

    if (parsedInput.primaryColor && space.tier !== "pro") {
      throw new AppError({
        code: "PAYMENT_REQUIRED",
        message: "You need a Pro subscription to set a primary color",
      });
    }

    const { spaceBrandingAllowed } = await getInstancePolicy();

    if (parsedInput.primaryColor && !spaceBrandingAllowed) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "Space branding is managed by the instance administrator",
      });
    }

    await runEffect(
      updateSpace({
        spaceId: space.id,
        name: parsedInput.name,
        primaryColor: parsedInput.primaryColor,
      }),
    );

    if (parsedInput.name) {
      identifyGroup({
        groupType: "space",
        groupKey: space.id,
        properties: {
          name: parsedInput.name,
        },
      });
    }

    track(ctx.user, {
      event: "space_update",
      properties: {
        space_name: parsedInput.name,
      },
      groups: {
        space: space.id,
      },
    });

    refresh();
  });

export const updateSpaceShowBrandingAction = authActionClient
  .metadata({ actionName: "update_space_show_branding" })
  .use(spaceUpdateAbilityMiddleware)
  .inputSchema(updateSpaceShowBrandingSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = ctx;

    if (parsedInput.showBranding && space.tier !== "pro") {
      throw new AppError({
        code: "PAYMENT_REQUIRED",
        message: "You need a Pro subscription to enable custom branding",
      });
    }

    const { spaceBrandingAllowed } = await getInstancePolicy();

    if (parsedInput.showBranding && !spaceBrandingAllowed) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "Space branding is managed by the instance administrator",
      });
    }

    await runEffect(
      updateSpaceShowBranding({
        spaceId: space.id,
        showBranding: parsedInput.showBranding,
      }),
    );

    identifyGroup({
      groupType: "space",
      groupKey: space.id,
      properties: {
        custom_branding: parsedInput.showBranding,
      },
    });

    track(ctx.user, {
      event: "space_update_show_branding",
      properties: {
        showBranding: parsedInput.showBranding,
      },
      groups: {
        space: space.id,
      },
    });

    refresh();
  });

export const updateSpaceHideAttributionAction = authActionClient
  .metadata({ actionName: "update_space_hide_attribution" })
  .use(spaceUpdateAbilityMiddleware)
  .inputSchema(updateSpaceHideAttributionSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = ctx;

    const { spaceAttributionConfigurable } = await getInstancePolicy();

    if (!spaceAttributionConfigurable) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "Attribution removal is not available on this instance",
      });
    }

    if (parsedInput.hideAttribution && space.tier !== "pro") {
      throw new AppError({
        code: "PAYMENT_REQUIRED",
        message: "You need a Pro subscription to remove attribution",
      });
    }

    await runEffect(
      updateSpaceHideAttribution({
        spaceId: space.id,
        hideAttribution: parsedInput.hideAttribution,
      }),
    );

    identifyGroup({
      groupType: "space",
      groupKey: space.id,
      properties: {
        hide_attribution: parsedInput.hideAttribution,
      },
    });

    track(ctx.user, {
      event: "space_update_hide_attribution",
      properties: {
        hide_attribution: parsedInput.hideAttribution,
      },
      groups: {
        space: space.id,
      },
    });

    refresh();
  });

export const updateSpaceSharedAction = authActionClient
  .metadata({ actionName: "update_space_shared" })
  .use(spaceUpdateAbilityMiddleware)
  .inputSchema(updateSpaceSharedSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = ctx;
    const { spacesAlwaysShared } = await getInstancePolicy();

    if (spacesAlwaysShared) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "Spaces are always shared on this instance",
      });
    }

    if (parsedInput.shared && space.tier !== "pro") {
      throw new AppError({
        code: "PAYMENT_REQUIRED",
        message: "You need a Pro subscription to share a space",
      });
    }

    const result = await runEffect(
      updateSpaceShared({
        spaceId: space.id,
        shared: parsedInput.shared,
        contactsConfirmed: parsedInput.contactsConfirmed,
      }).pipe(
        Effect.as({ ok: true as const }),
        Effect.catchTags({
          SharingContactsUnconfirmedError: () =>
            Effect.succeed({
              ok: false as const,
              reason: "contactsUnconfirmed" as const,
            }),
        }),
      ),
    );
    if (!result.ok) {
      return result;
    }

    identifyGroup({
      groupType: "space",
      groupKey: space.id,
      properties: {
        shared: parsedInput.shared,
      },
    });

    track(ctx.user, {
      event: "space_update_shared",
      properties: {
        shared: parsedInput.shared,
      },
      groups: {
        space: space.id,
      },
    });

    refresh();

    return result;
  });

export const getSpaceImageUploadUrlAction = authActionClient
  .metadata({ actionName: "get_space_image_upload_url" })
  .use(spaceUpdateAbilityMiddleware)
  .inputSchema(spaceImageUploadSchema)
  .action(async ({ ctx, parsedInput }) => {
    return await createAssetUploadUrl({
      profile: spaceIconAssetProfile,
      entityId: ctx.space.id,
      fileType: parsedInput.fileType,
      fileSize: parsedInput.fileSize,
    });
  });

export const updateSpaceImageAction = authActionClient
  .metadata({ actionName: "update_space_image" })
  .use(spaceUpdateAbilityMiddleware)
  .inputSchema(updateSpaceImageSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = ctx;

    assertAssetKey(parsedInput.imageKey, {
      profile: spaceIconAssetProfile,
      entityId: space.id,
    });

    await runEffect(
      updateSpaceImage({
        spaceId: space.id,
        imageKey: parsedInput.imageKey,
      }),
    );

    refresh();
  });

export const removeSpaceImageAction = authActionClient
  .metadata({ actionName: "remove_space_image" })
  .use(spaceUpdateAbilityMiddleware)
  .action(async ({ ctx }) => {
    await runEffect(
      updateSpaceImage({ spaceId: ctx.space.id, imageKey: null }),
    );

    refresh();
  });
