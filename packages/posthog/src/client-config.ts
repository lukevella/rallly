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
      // Names also live in attributes: a delete button's aria-label, an
      // avatar's alt, the poll's Open Graph tags
      maskAttributeFn: (name, value, element) =>
        maskReplayAttribute(name, value, window.location.pathname, element),
      // Every URL the recording keeps (page URLs and network requests)
      // passes through here
      maskCapturedNetworkRequestFn: (request) => ({
        ...request,
        name: redactUrlCredentials(request.name),
      }),
    },
  };
}

/**
 * Paths whose text is masked in full. The invite page is public and shows
 * participants' names in labels, lists and sentences ("Thanks, Jessie"),
 * their comments, and the organizer's own title and description, so
 * marking each spot would leak the first one missed. Text there is masked
 * unless an element opts it back in.
 */
const fullyMaskedPathPrefixes = ["/invite/"];

/**
 * Masks every character inside an element wherever it renders. The path is
 * read when the recorder serializes the text, which a client-side navigation
 * could in principle reach before the URL changes; the marker goes with the
 * content, so it holds either way.
 */
export const REPLAY_MASK_ATTRIBUTE = "data-replay-mask";

/**
 * Opts an element's text back in under a masked element or path, for text
 * that is never personal: dates, times and the app's own fixed labels. Only
 * email addresses are masked inside. Put it on the element that holds the
 * text, never on a container that may hold a name, and nest
 * data-replay-mask inside it for anything that does.
 */
export const REPLAY_UNMASK_ATTRIBUTE = "data-replay-unmask";

/**
 * The nearest marker decides; text under neither falls back to the path,
 * which covers what renders outside the marked frame, such as portalled
 * sheets and the document title.
 */
export function maskReplayText(
  text: string,
  pathname: string,
  element?: Element | null,
) {
  const marker = element?.closest(
    `[${REPLAY_MASK_ATTRIBUTE}],[${REPLAY_UNMASK_ATTRIBUTE}]`,
  );
  const maskAll = marker
    ? !marker.hasAttribute(REPLAY_UNMASK_ATTRIBUTE)
    : fullyMaskedPathPrefixes.some((prefix) => pathname.startsWith(prefix));
  if (maskAll) {
    return text.replace(/\S/g, "*");
  }
  return maskEmails(text);
}

/**
 * Attributes that carry readable text. The rest (classes, ids, styles,
 * hrefs) are left alone, or the replay loses its layout.
 */
const textAttributes = new Set([
  "alt",
  "aria-description",
  "aria-label",
  "aria-placeholder",
  "aria-valuetext",
  "content",
  "placeholder",
  "title",
]);

/** The same rule as maskReplayText, for attributes that carry text. */
export function maskReplayAttribute(
  name: string,
  value: string,
  pathname: string,
  element?: Element | null,
) {
  if (!textAttributes.has(name.toLowerCase())) {
    return value;
  }
  return maskReplayText(value, pathname, element);
}

/**
 * Query parameters that carry a credential: an emailed invite link's token,
 * under either name the invite page accepts. It lets its holder see the
 * invitee's details and edit their response.
 */
const credentialParams = ["token", "invite"];

const credentialParamPattern = new RegExp(
  `([?&](?:${credentialParams.join("|")})=)[^&#]*`,
  "gi",
);

export function redactUrlCredentials(url: string) {
  return url.replace(credentialParamPattern, "$1[redacted]");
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
