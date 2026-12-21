import { createCn } from "cn/engine";
import tables from "./cn-tables";

/**
 * The merge tables are compiled ahead of time by cn-build.mjs, fitted to the
 * classes the apps use and to the `@theme` scales. `cn/config` would compile
 * them in the browser and ship its compiler to every page.
 */
export const cn = createCn(tables);
