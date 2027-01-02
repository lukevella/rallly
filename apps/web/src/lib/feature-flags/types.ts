export interface FeatureFlagConfig {
  storage: boolean;
  billing: boolean;
  feedback: boolean;
  emailLogin: boolean;
  captcha: boolean;
  registration: boolean;
  calendars: boolean;
  outlookCalendar: boolean;
  conferencing: boolean;
  events: boolean;
  eventTypes: boolean;
  quickCreate: boolean;
  inProcessRateLimit: boolean;
  api: boolean;
  webhooks: boolean;
  updateCheck: boolean;
  reviewRequests: boolean;
  openPollLimit: boolean;
  apiPollQuota: boolean;
  createPollPrompt: boolean;
  hostedLegalLinks: boolean;
  inviteSessionReplay: boolean;
}

export type Feature = keyof FeatureFlagConfig;
