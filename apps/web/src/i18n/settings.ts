import allLanguages from "@rallly/languages";
import type { InitOptions } from "i18next";
import type { AppNamespace } from "./types";

export const fallbackLng = "en";
export const languages = Object.keys(allLanguages);
export const defaultNS = "app";

// No fallbackNS: a route that does not load `app` must not look for its keys
// there, or the server and the browser could render different text.
export function getOptions(
  lng = fallbackLng,
  ns: AppNamespace | AppNamespace[] = defaultNS,
): InitOptions {
  return {
    supportedLngs: languages,
    fallbackLng,
    lng,
    defaultNS,
    ns,
  };
}
