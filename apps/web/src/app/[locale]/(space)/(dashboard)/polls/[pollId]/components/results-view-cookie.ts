export type ResultsView = "list" | "table";
export type ResultsSort = "popularity" | "date";

/** The results view a host last picked, so every poll opens in it. */
export const RESULTS_VIEW_COOKIE = "poll-results-view";

export function parseResultsView(value: string | null | undefined) {
  return value === "table" || value === "list" ? value : undefined;
}

/** The sort order a host last picked, so every poll's results open in it. */
export const RESULTS_SORT_COOKIE = "poll-results-sort";

export function parseResultsSort(value: string | null | undefined) {
  return value === "popularity" || value === "date" ? value : undefined;
}
