import "server-only";
import { env } from "@/env";
import { isApiPollQuotaEnabled } from "@/features/api-keys/quota/constants";
import { isBillingEnabled } from "@/features/billing/constants";
import {
  isCalendarEventsEnabled,
  isCalendarsEnabled,
} from "@/features/calendars/constants";
import { isConferencingEnabled } from "@/features/conferencing/constants";
import { isEventTypesEnabled } from "@/features/event-types/constants";
import { isFeedbackEnabled } from "@/features/feedback/constants";
import { isOpenPollLimitEnabled } from "@/features/poll/limit/constants";
import { isQuickCreateEnabled } from "@/features/quick-create/constants";
import { isReviewRequestEnabled } from "@/features/review-request/constants";
import { isEventsEnabled } from "@/features/scheduled-event/constants";
import { isSelfHosted } from "@/lib/constants";
import type { FeatureFlagConfig } from "@/lib/feature-flags/types";
import { isStorageEnabled } from "@/lib/storage";

const isEmailLoginEnabled = env.EMAIL_LOGIN_ENABLED === "true";
const isRegistrationEnabled = env.REGISTRATION_ENABLED === "true";

export const featureFlagConfig: FeatureFlagConfig = {
  storage: isStorageEnabled,
  billing: isBillingEnabled,
  feedback: isFeedbackEnabled,
  emailLogin: isEmailLoginEnabled,
  // Both halves of the Turnstile pair are needed: the site key renders the
  // widget and the secret verifies its tokens. With only one set, captcha
  // is disabled rather than half working.
  captcha: !!env.TURNSTILE_SECRET_KEY && !!env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  // Independent of emailLogin: an SSO-only instance still provisions accounts
  // on first sign-in, and the create hook in lib/auth.ts enforces this flag
  // on every path that mints an account, social callbacks included.
  registration: isRegistrationEnabled,
  // On for everyone. A test user can have both calendar features before that:
  // see `getCalendarAccess` in features/calendars/data.ts.
  calendars: isCalendarsEnabled,
  // Creating events needs a sensitive Google scope, so it stays off until the
  // operator's Google app is approved for it, as the cloud's is. Reading busy
  // times does not wait for that.
  calendarEvents: isCalendarEventsEnabled,
  conferencing: isConferencingEnabled,
  // Public event pages are unreleased: off everywhere but development until
  // the operator opts in.
  events: isEventsEnabled,
  eventTypes: isEventTypesEnabled,
  quickCreate: isQuickCreateEnabled,
  // Self-hosted runs one process, so a per-process counter is an exact rate
  // limit and Redis is not required. Cloud runs many short-lived instances,
  // where a per-process counter is no limit at all, so it must use KV.
  inProcessRateLimit: isSelfHosted,
  // The API launches cloud first; self-hosted gets it once the release
  // channel carries the API host and its docs.
  api: !isSelfHosted,
  // Webhooks ride on the API capability: the docs live with the API reference.
  webhooks: !isSelfHosted,
  // Cloud deploys continuously and is never behind a release; the check
  // exists for operators who pull images.
  updateCheck: isSelfHosted,
  // Review sites list the cloud product; nobody to review it for self-hosted.
  reviewRequests: isReviewRequestEnabled,
  // Caps open polls per organizer by tier. Billing only: the ladder sells
  // Pro, and without billing every space already has every paid feature.
  openPollLimit: isOpenPollLimitEnabled,
  // Caps API-created polls per space per month. Billing only: the add-on is
  // something to buy, and without billing there is nothing to meter against.
  apiPollQuota: isApiPollQuotaEnabled,
  // Asks participants to try the cloud product. On a self-hosted instance a
  // participant usually has no account to create a poll with.
  createPollPrompt: !isSelfHosted,
  // Links to the hosted product's terms and privacy policy. They don't cover
  // a self-hosted instance, whose operator sets their own.
  hostedLegalLinks: !isSelfHosted,
  // Records a small sample of participants on the invite page for the hosted
  // product's own research. An operator's participants are not ours to watch,
  // even if their build carries a PostHog key.
  inviteSessionReplay: !isSelfHosted,
};
