import * as z from "zod";

export const DEFAULT_PAGE_SIZE = 50;

export const pageSchema = z.coerce.number().int().min(1).catch(1);

export const querySchema = z
  .string()
  .optional()
  .transform((val) => val?.trim() || undefined);

// "all" is explicit because no status means the default, open. Canceled
// is left out: the filter menu doesn't offer it, so a URL asking for it
// would filter the list with no pill to show or clear it.
export const statusSchema = z
  .enum(["open", "closed", "scheduled", "all"])
  .optional()
  .catch("open")
  .default("open");

export const pageSizeSchema = z.coerce
  .number()
  .int()
  .min(1)
  .transform((val) => Math.min(val, 100))
  .catch(DEFAULT_PAGE_SIZE);

export const memberSchema = z
  .string()
  .optional()
  .transform((val) => val?.trim() || undefined);

export const searchParamsSchema = z.object({
  status: statusSchema,
  page: pageSchema,
  pageSize: pageSizeSchema,
  q: querySchema,
  member: memberSchema,
});
