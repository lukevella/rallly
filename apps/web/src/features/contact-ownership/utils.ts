/**
 * Two members can each have a "Family" group that has nothing to do with the
 * other's, so groups whose names clash are numbered, never merged. Returns the
 * first free name; names compare without case, like the column.
 */
export function numberGroupName(name: string, taken: Iterable<string>) {
  const names = new Set(Array.from(taken, (other) => other.toLowerCase()));
  let candidate = name;
  for (let n = 2; names.has(candidate.toLowerCase()); n++) {
    candidate = `${name} (${n})`;
  }
  return candidate;
}
