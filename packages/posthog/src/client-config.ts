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
    // Off until initPostHog starts it for a sampled user or page, so turning
    // replay on in the project settings never records everyone
    disable_session_recording: true,
    session_recording: {
      maskAllInputs: true,
      // maskTextFn only sees text matched by maskTextSelector, so match all
      // text; maskReplayText decides what each piece becomes
      maskTextSelector: "*",
      maskTextFn: (text, element) =>
        maskReplayText(text, window.location.pathname, element),
    },
  };
}

/**
 * Paths whose text is masked in full. The invite page is public and shows
 * participants' names in labels, lists and sentences ("Voting as Jessie"),
 * their comments, and the organizer's own title and description, so marking
 * each spot would leak the first one missed. Replays of it show layout and
 * interaction, with every character replaced.
 */
const fullyMaskedPathPrefixes = ["/invite/"];

/**
 * Marks an element whose text is masked in full wherever it renders. The
 * path is read when the recorder serializes the text, which a client-side
 * navigation could in principle reach before the URL changes; the marker
 * goes with the content, so it holds either way. The path check still covers
 * what renders outside the marked element: portalled sheets and the title.
 */
export const REPLAY_MASK_ATTRIBUTE = "data-replay-mask";

export function maskReplayText(
  text: string,
  pathname: string,
  element?: Element | null,
) {
  if (
    fullyMaskedPathPrefixes.some((prefix) => pathname.startsWith(prefix)) ||
    element?.closest(`[${REPLAY_MASK_ATTRIBUTE}]`)
  ) {
    return text.replace(/\S/g, "*");
  }
  return maskEmails(text);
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
 * Ceiling on the share of invite page sessions recorded. The page is the
 * busiest in the app, about 280k sessions a week in December 2026, so this
 * is at most about 6k recordings a month before the minimum duration drops
 * the short ones. Recording also goes through the project's own sample rate
 * (Session replay settings in PostHog), so lowering that thins invite
 * replays further without a deploy; raising past this needs a code change.
 */
export const INVITE_REPLAY_SAMPLE_PERCENT = 0.5;

// FNV-1a
function hash(key: string) {
  let value = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    value ^= key.charCodeAt(i);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

/**
 * Deterministic per user, so a sampled user is recorded on every visit and
 * replays show whole journeys rather than one session from many users.
 */
export function isInReplaySample(userId: string) {
  return hash(userId) % 100 < REPLAY_SAMPLE_PERCENT;
}

/**
 * Deterministic per PostHog session, so reloading the invite page or opening
 * another one in the same session keeps one answer and the recording stays
 * whole. Resolves to a hundredth of a percent.
 */
export function isInInviteReplaySample(sessionId: string) {
  return hash(sessionId) % 10_000 < INVITE_REPLAY_SAMPLE_PERCENT * 100;
}
