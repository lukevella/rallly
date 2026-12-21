import { createCn } from "cn/engine";
import tables from "./cn-tables";

/**
 * The merge tables are compiled ahead of time from cn.config.mjs. `cn/config`
 * would compile them in the browser and ship its compiler to every page.
 */
export const cn = createCn(tables);
