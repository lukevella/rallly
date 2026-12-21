/**
 * Input for `cn build`. After a change here or a `cn` upgrade, run
 * `pnpm cn:build` and commit src/lib/cn-tables.ts; CI fails when it is stale.
 *
 * Registers the radius tokens from `@theme` in tailwind-config/shared-styles.css
 * so a caller's `rounded-*` replaces a component's `rounded-control*` instead of
 * leaving both for CSS order to decide.
 */
export default {
  extend: {
    theme: {
      radius: [
        "control-xs",
        "control-sm",
        "control",
        "control-lg",
        "popup",
        "dock",
      ],
    },
  },
};
