import "server-only";

import { Effect } from "effect";
import { updateTag } from "next/cache";
import { query } from "@/lib/effect/db";
import { replaceStoredAsset } from "@/lib/storage/asset-upload";
import { instanceSettingsTag } from "./constants";
import type { BrandingLogoType, FooterLink } from "./schema";

export const updateInstanceSettings = Effect.fn(
  "instanceSettings.updateInstanceSettings",
)(function* (data: {
  disableUserRegistration?: boolean;
  appName?: string;
  primaryColor?: string;
  primaryColorDark?: string;
  hideAttribution?: boolean;
}) {
  // The id 1 row is seeded by migration, so it always exists
  yield* query((db) =>
    db.instanceSettings.update({
      where: {
        id: 1,
      },
      data,
    }),
  );

  updateTag(instanceSettingsTag);
});

export const updateInstanceLogo = Effect.fn(
  "instanceSettings.updateInstanceLogo",
)(function* ({
  logoType,
  imageKey,
}: {
  logoType: BrandingLogoType;
  imageKey: string | null;
}) {
  const instanceSettings = yield* query((db) =>
    db.instanceSettings.findUnique({
      where: {
        id: 1,
      },
      select: {
        logo: true,
        logoDark: true,
        logoIcon: true,
      },
    }),
  );

  // `replaceStoredAsset` only schedules the old object's deletion with
  // `after()`, so the one thing that can reject here is the Prisma write.
  yield* query((db) =>
    replaceStoredAsset({
      currentKey: instanceSettings?.[logoType],
      nextKey: imageKey,
      persist: async () => {
        await db.instanceSettings.update({
          where: {
            id: 1,
          },
          data: {
            [logoType]: imageKey,
          },
        });

        updateTag(instanceSettingsTag);
      },
    }),
  );
});

export const updateInstanceFooterLinks = Effect.fn(
  "instanceSettings.updateInstanceFooterLinks",
)(function* (footerLinks: FooterLink[]) {
  yield* query((db) =>
    db.instanceSettings.update({
      where: {
        id: 1,
      },
      data: {
        footerLinks,
      },
    }),
  );

  updateTag(instanceSettingsTag);
});
