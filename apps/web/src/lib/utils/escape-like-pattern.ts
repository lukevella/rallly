/**
 * Prisma passes insensitive `contains` and `equals` values to ILIKE as is, so
 * `%` and `_` act as wildcards. Escape them (and the escape character) to match
 * literally. An insensitive `in` compiles to LOWER() and must not be escaped.
 */
export function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}
