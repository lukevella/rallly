import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "cn/build";
import { withCn } from "cn/next";

const ui = dirname(fileURLToPath(import.meta.url));
const root = resolve(ui, "../..");

/**
 * Options for `cn build`, run from `cwd`. `cn` in src/lib/utils.ts reads the
 * tables it writes to src/lib/cn-tables.ts, which is not committed.
 *
 * apps/web and apps/landing both write that one file, so the options must
 * give the same tables whichever app runs them:
 * - `content` scans the sources of both apps and of this package. It lists
 *   directories, not globs, because cn matches globs only inside `cwd`. The
 *   paths are relative to `cwd`: the dev watcher compares an edited file in
 *   `cwd` with them, and it ignores absolute paths. A missing directory is
 *   skipped (a pruned Docker build).
 * - `css` registers the `@theme` scales of the shared stylesheet, such as the
 *   `rounded-control*` radius tokens, so `rounded-lg` replaces
 *   `rounded-control`. The landing stylesheet adds only a font, which cn
 *   accepts without registration.
 */
export const cnBuildOptions = (cwd) => ({
  cwd,
  content: ["apps/web/src", "apps/landing/src", "packages/ui/src"].map((dir) =>
    relative(cwd, resolve(root, dir)),
  ),
  css: resolve(root, "packages/tailwind-config/shared-styles.css"),
  out: resolve(ui, "src/lib/cn-tables.ts"),
});

/**
 * Writes the tables when `next dev` or `next build` starts, from the app
 * folder Next runs in. In dev it also rebuilds them when a file in that
 * folder uses a class group the tables dropped. A file in another folder is
 * picked up at the next start.
 */
export const withCnTables = (nextConfig) =>
  withCn(nextConfig, cnBuildOptions(process.cwd()));

/** `pnpm cn:build`, for type checks and unit tests outside Next. */
export const buildCnTables = () => build(cnBuildOptions(ui));

// Run as a script. No top-level await: Next loads next.config.ts, and this
// module with it, through require().
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  buildCnTables().then((result) => {
    for (const warning of result.warnings) console.warn(`cn: ${warning}`);
    console.log(
      `cn: ${result.usedGroups}/${result.totalGroups} class groups kept from ${result.scannedFiles} files`,
    );
  });
}
