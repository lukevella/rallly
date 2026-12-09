import type { PostHogConfig } from "posthog-js/dist/module.slim";

/**
 * Persistence options for the browser client. The anonymous id lives in a
 * cookie scoped to the registrable domain, so a visitor keeps one id from
 * rallly.co through to app.rallly.co. When they sign in, initPostHog
 * identifies them, which merges that anonymous id (and every marketing
 * pageview on it) into their person.
 *
 * Person profiles stay identified-only: anonymous visitors never get a
 * person until they sign in. Never call posthog.group() from the browser:
 * registering a group turns person processing on for whatever distinct id is
 * current, identified or not, which mints an empty person per visitor. Group
 * membership is attached server-side by track() and identifyGroup.
 */
export function getPostHogInitOptions(): Partial<PostHogConfig> {
  return {
    person_profiles: "identified_only",
    persistence: "localStorage+cookie",
    cross_subdomain_cookie: true,
    // localStorage is per origin, so rallly.co and app.rallly.co each keep a
    // copy that goes stale when the other signs in or out. The shared cookie
    // is the one source both see.
    cookieWinsOnConflict: true,
    // Off until initPostHog starts it for a sampled user, so turning replay
    // on in the project settings never records everyone
    disable_session_recording: true,
    session_recording: {
      maskAllInputs: true,
      // maskTextFn only sees text matched by maskTextSelector, so match all
      // text; maskEmails returns everything but email addresses unchanged
      maskTextSelector: "*",
      maskTextFn: maskEmails,
    },
  };
}

const emailPattern = /[^\s@]+@[^\s@]+\.[^\s@]+/g;

export function maskEmails(text: string) {
  return text.replace(emailPattern, (match) => "*".repeat(match.length));
}

/**
 * Share of signed-in users whose sessions are recorded. Sized to about 20k
 * recordings a month against roughly 12k signed-in app sessions a day.
 */
export const REPLAY_SAMPLE_PERCENT = 5;

/**
 * Deterministic per user, so a sampled user is recorded on every visit and
 * replays show whole journeys rather than one session from many users.
 */
export function isInReplaySample(userId: string) {
  // FNV-1a
  let hash = 0x811c9dc5;
  for (let i = 0; i < userId.length; i++) {
    hash ^= userId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 100 < REPLAY_SAMPLE_PERCENT;
}
