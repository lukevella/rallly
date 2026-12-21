import { cache } from "react";
import { defaultNS } from "@/i18n/settings";
import type { AppNamespace } from "@/i18n/types";

import { initI18next } from "./i18n";
import { getLocale } from "./server/get-locale";

export const getTranslation = cache(
  async <Ns extends AppNamespace = "app">(ns?: Ns) => {
    const locale = await getLocale();
    const namespace = (ns ?? defaultNS) as Ns;

    const { i18n } = await initI18next({ lng: locale, ns: namespace });
    return {
      t: i18n.getFixedT(locale, namespace),
      i18n,
    };
  },
);
