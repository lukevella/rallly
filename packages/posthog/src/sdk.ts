// Loaded on demand by client.ts. The imports stay static here so the bundler
// keeps only the replay extension; a dynamic import of extension-bundles
// would pull in every extension.
import { SessionReplayExtensions } from "posthog-js/dist/extension-bundles";
import posthog from "posthog-js/dist/module.slim";

export { posthog, SessionReplayExtensions };
