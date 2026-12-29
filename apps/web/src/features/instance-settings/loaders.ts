import "server-only";

import { Effect } from "effect";
import { cache } from "react";
import { isSelfHosted } from "@/lib/constants";
import { runEffect } from "@/lib/effect/run";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { getInstanceSettings } from "./data";
import { UpdateChecker } from "./service";

export const loadUpdateStatus = cache(async () => {
  if (!isFeatureEnabled("updateCheck")) {
    return null;
  }

  const { instanceId } = await getInstanceSettings();

  if (!instanceId) {
    return null;
  }

  return runEffect(
    UpdateChecker.use((checker) => checker.check({ instanceId })).pipe(
      Effect.provide(UpdateChecker.layer),
    ),
  );
});

/**
 * Footer links for the login and invite page footers.
 *
 * Deliberately not routed through the branding config: these carry legal
 * disclosures (Impressum, privacy policy) that self-hosted instances are
 * required to make reachable, so they are not gated behind the white label
 * add-on the way the rest of the branding settings are.
 *
 * Cloud has its own static links (RAL-1563) and never reads this column.
 */
export const loadFooterLinks = cache(async () => {
  if (!isSelfHosted) {
    return [];
  }

  const { footerLinks } = await getInstanceSettings();

  return footerLinks;
});
