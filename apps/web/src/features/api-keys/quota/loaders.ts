import "server-only";

import { cache } from "react";
import { getApiPollQuota } from "@/features/api-keys/quota/data";
import { loadActiveSpace } from "@/features/space/loaders";
import { isFeatureEnabled } from "@/lib/feature-flags/server";

/**
 * The active space's API poll quota for the current month. Null when API
 * polls are not limited, so there is no usage to show.
 */
export const loadApiPollQuota = cache(async () => {
  if (!isFeatureEnabled("apiPollQuota")) {
    return null;
  }

  const space = await loadActiveSpace();
  return getApiPollQuota({ spaceId: space.id, now: new Date() });
});
