import { posthog } from "@rallly/posthog/client";

/**
 * Where the frame's events go: the page's category and the properties that
 * say what it shows, which every event carries. Plain data, so a server
 * page can pass it to the client parts.
 */
export type InviteFrameAnalytics = {
  category: string;
  properties: Record<string, string>;
};

export function captureFrameEvent(
  analytics: InviteFrameAnalytics,
  action: string,
  properties?: Record<string, unknown>,
) {
  posthog?.capture(`${analytics.category}:${action}`, {
    ...analytics.properties,
    ...properties,
  });
}
