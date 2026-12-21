import type { Resource } from "i18next";
import { initI18next } from "./i18n";
import type { AppNamespace } from "./types";

/**
 * One complete set of strings for the locale. The fallback languages fill only
 * the keys the locale has not translated yet, so the document does not carry a
 * second copy of every string.
 */
export function mergeFallbacks({
  data,
  languages,
  ns,
}: {
  data: Resource;
  /** Most preferred first, as in `i18n.languages`. */
  languages: readonly string[];
  ns: AppNamespace;
}) {
  return Object.assign(
    {},
    ...languages.toReversed().map((lng) => data[lng]?.[ns]),
  ) as Record<string, string>;
}

/** The translations a provider passes to the browser. */
export async function loadClientResources({
  locale,
  ns,
}: {
  locale: string;
  ns: AppNamespace;
}): Promise<Resource> {
  const { i18n } = await initI18next({ lng: locale, ns });

  return {
    [locale]: {
      [ns]: mergeFallbacks({
        data: i18n.store.data,
        languages: i18n.languages,
        ns,
      }),
    },
  };
}
