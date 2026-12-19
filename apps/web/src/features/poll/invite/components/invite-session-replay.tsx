"use client";

import { startInviteReplay } from "@rallly/posthog/client";
import * as React from "react";

/**
 * Puts the invite page in the replay sample while it is mounted. Which
 * sessions are recorded and how their text is masked is decided in
 * @rallly/posthog. Renders nothing.
 */
export function InviteSessionReplay() {
  React.useEffect(() => startInviteReplay(), []);
  return null;
}
