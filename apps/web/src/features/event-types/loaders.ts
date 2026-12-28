import "server-only";

import { cache } from "react";
import { loadActiveSpaceContentScope } from "@/features/space/loaders";
import { getEventTypes } from "./data";

export const loadEventTypes = cache(async () => {
  const scope = await loadActiveSpaceContentScope();
  return getEventTypes(scope);
});
