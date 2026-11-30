export type ResultsView = "list" | "table";

/** The results view a host last picked, so every poll opens in it. */
export const RESULTS_VIEW_COOKIE = "poll-results-view";

export function parseResultsView(value: string | null | undefined) {
  return value === "table" || value === "list" ? value : undefined;
}
