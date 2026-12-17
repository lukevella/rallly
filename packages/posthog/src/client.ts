"use client";
// The slim build leaves out every extension (replay, surveys, flags,
// exception capture, history autocapture), roughly halving the SDK. Browser
// errors go to Sentry, and trackHistoryPageviews below replaces history
// autocapture. Replay is added back on its own: the wrapper is small and the
// recorder script only loads for a sampled user.
//
// Both live in sdk.ts, imported on demand, so the SDK is not part of the
// code a page needs to start. Calls made before it loads wait in a queue.
import type { PostHog } from "posthog-js/dist/module.slim";
import type React from "react";

import { getPostHogInitOptions, isInReplaySample } from "./client-config";

type Client = Pick<PostHog, "capture" | "reset" | "setPersonProperties">;

let sdk: PostHog | undefined;
let queue: ((client: PostHog) => void)[] | null = [];

function call(fn: (client: PostHog) => void) {
  if (sdk) {
    fn(sdk);
  } else {
    // null once the SDK has failed to load: drop the call
    queue?.push(fn);
  }
}

/**
 * The browser client. Calls made before the SDK has loaded are replayed in
 * order once it has, after the visitor's identity is set.
 */
export const posthog: Client = {
  capture: (...args) => {
    call((client) => client.capture(...args));
    return undefined;
  },
  reset: (...args) => call((client) => client.reset(...args)),
  setPersonProperties: (...args) =>
    call((client) => client.setPersonProperties(...args)),
};

let initialized = false;
let syncedDistinctId: string | null | undefined;
let lastPathname: string | undefined;

/**
 * Captures a $pageview when a client-side navigation changes the path, which
 * is what capture_pageview: "history_change" does through the history
 * autocapture extension in the full build.
 */
function trackHistoryPageviews(client: PostHog) {
  lastPathname = window.location.pathname;

  const capture = (navigationType: string) => {
    const { pathname } = window.location;
    if (pathname === lastPathname) return;
    lastPathname = pathname;
    // Runs inside the router's own history call, so analytics must never
    // throw back into navigation
    try {
      client.capture("$pageview", { navigation_type: navigationType });
    } catch {}
  };

  for (const method of ["pushState", "replaceState"] as const) {
    const original = window.history[method];
    window.history[method] = function (...args) {
      original.apply(this, args);
      capture(method);
    };
  }
  window.addEventListener("popstate", () => capture("popstate"));
}

function syncIdentity(client: PostHog, distinctId: string | null | undefined) {
  syncedDistinctId = distinctId;

  // Merges the persisted anonymous id into the user the first time they load
  // a page signed in. posthog-js only merges from an anonymous id, so a
  // browser still carrying another account's id is switched, not merged.
  if (distinctId && client.get_distinct_id() !== distinctId) {
    client.identify(distinctId);
  }

  // null means the page knows nobody is signed in. A session that expired or
  // was revoked never ran signOut(), so the persisted id still belongs to the
  // last account; drop it rather than attribute this visitor's events to
  // them. undefined (the landing site) cannot see the session, so it leaves
  // the id alone.
  if (
    distinctId === null &&
    client.get_property("$user_state") === "identified"
  ) {
    client.reset();
  }

  syncSessionRecording(client, distinctId);
}

/**
 * Records signed-in users in the replay sample and nobody else. undefined
 * (the landing site) never starts a recording.
 */
function syncSessionRecording(
  client: PostHog,
  distinctId: string | null | undefined,
) {
  const shouldRecord = !!distinctId && isInReplaySample(distinctId);
  if (shouldRecord) {
    if (!client.sessionRecordingStarted()) {
      // The sample is chosen here, so skip the project's own sampling and
      // linked flag; minimum duration still applies
      client.startSessionRecording(true);
    }
  } else {
    // Unconditional: a recorder still loading reports not started, and
    // stopping also keeps it from starting once it loads
    client.stopSessionRecording();
  }
}

/**
 * Waits for the page to finish loading and the main thread to go quiet, so
 * the SDK never competes with the page's own startup.
 */
function whenIdle(fn: () => void) {
  const schedule = () => {
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(fn, { timeout: 3000 });
    } else {
      setTimeout(fn, 1);
    }
  };
  if (document.readyState === "complete") {
    schedule();
  } else {
    window.addEventListener("load", schedule, { once: true });
  }
}

async function load(apiKey: string) {
  const { posthog: client, SessionReplayExtensions } = await import("./sdk");

  client.init(apiKey, {
    debug: false,
    api_host: process.env.NEXT_PUBLIC_POSTHOG_API_HOST,
    ui_host: process.env.NEXT_PUBLIC_POSTHOG_UI_HOST,
    capture_pageview: true,
    capture_pageleave: true,
    enable_heatmaps: false,
    autocapture: false,
    capture_performance: {
      web_vitals: false,
    },
    ...getPostHogInitOptions(),
    __extensionClasses: SessionReplayExtensions,
  });

  trackHistoryPageviews(client);
  syncIdentity(client, syncedDistinctId);

  sdk = client;
  const pending = queue ?? [];
  queue = null;
  for (const fn of pending) {
    fn(client);
  }
}

/**
 * Initialise the browser client once per page load. Idempotent and safe to
 * call during render, which is deliberate: it has to run before any child
 * effect captures an event, and effects run child-first. Events captured
 * before the SDK loads are queued, not dropped. No-op on the server and when
 * no key is configured.
 *
 * With `defer`, the SDK loads once the page has loaded and gone idle;
 * otherwise it starts loading straight away.
 */
export function initPostHog({
  distinctId,
  defer = false,
}: {
  distinctId?: string | null;
  defer?: boolean;
} = {}) {
  const apiKey = process.env.NEXT_PUBLIC_POSTHOG_API_KEY;
  if (typeof window === "undefined" || !apiKey) {
    return;
  }
  if (initialized) {
    // Re-sync only when the session actually changed (e.g. a refresh after
    // a failed session read). Re-running on every render would re-identify
    // the old user in the window between signOut()'s reset() and navigation.
    if (distinctId !== syncedDistinctId) {
      if (sdk) {
        syncIdentity(sdk, distinctId);
      } else {
        // load() identifies whoever is current once the SDK arrives
        syncedDistinctId = distinctId;
      }
    }
    return;
  }
  initialized = true;
  syncedDistinctId = distinctId;

  const start = () => {
    load(apiKey).catch(() => {
      // Analytics must never break the page; an ad blocker refusing the
      // chunk lands here
      queue = null;
    });
  };

  if (defer) {
    whenIdle(start);
  } else {
    start();
  }
}

/**
 * Wrap the page content in this so the client is initialised before any
 * descendant renders or runs an effect — a sibling placed earlier in the
 * tree is not enough once Suspense boundaries stream in out of order. Pass
 * the logged-in user's id so the session is identified from its first
 * event, null where the page can see there is no logged-in user (anonymous
 * visitors and guests), and omit it where it cannot see the session at all.
 *
 * Sign-in flows end in a full navigation so the next load identifies, and
 * sign-out calls posthog.reset() so the browser gets a fresh anonymous id.
 * A later render with a different id re-syncs the identity.
 */
export function PostHogInit({
  distinctId,
  defer,
  children,
}: {
  distinctId?: string | null;
  /** Load the SDK only once the page has loaded and gone idle. */
  defer?: boolean;
  children: React.ReactNode;
}) {
  initPostHog({ distinctId, defer });
  return children;
}
