export interface FeatureFlagConfig {
  storage: boolean;
  billing: boolean;
  feedback: boolean;
  emailLogin: boolean;
  captcha: boolean;
  registration: boolean;
  calendars: boolean;
  conferencing: boolean;
  eventTypes: boolean;
  quickCreate: boolean;
  inProcessRateLimit: boolean;
  api: boolean;
  webhooks: boolean;
  updateCheck: boolean;
  reviewRequests: boolean;
  openPollLimit: boolean;
  apiPollQuota: boolean;
  emailInviteQuota: boolean;
  createPollPrompt: boolean;
  hostedLegalLinks: boolean;
  contacts: boolean;
}

export type Feature = keyof FeatureFlagConfig;
