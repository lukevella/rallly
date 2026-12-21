"use client";

import { LocaleProvider } from "@rallly/ui/locale-provider";
import type { Resource } from "i18next";
import { createInstance } from "i18next";
import ICU from "i18next-icu";
import React from "react";
import type { UseTranslationResponse } from "react-i18next";
import {
  Trans as BaseTrans,
  I18nContext,
  I18nextProvider,
  useTranslation as useTranslationOrg,
} from "react-i18next";
import { initReactI18next } from "react-i18next/initReactI18next";
import { defaultNS, getOptions } from "./settings";
import type { AppNamespace, TxKeyPath } from "./types";

export function useTranslation<Ns extends AppNamespace = "app">(ns?: Ns) {
  const namespace = (ns ?? defaultNS) as Ns;
  const translation = useTranslationOrg(namespace) as UseTranslationResponse<
    Ns,
    undefined
  >;

  if (process.env.NODE_ENV === "development") {
    const { i18n } = translation;
    if (!i18n.languages.some((lng) => i18n.hasResourceBundle(lng, namespace))) {
      // Production renders the English defaults instead, which is easy to miss.
      throw new Error(
        `The "${namespace}" translations are not loaded on this route. A component that renders on the invite page must use the "invite" namespace; any other route must mount AppProviders in its layout.`,
      );
    }
  }

  return translation;
}

function createClientInstance({
  locale,
  resources,
}: {
  locale: string;
  resources: Resource;
}) {
  const instance = createInstance().use(initReactI18next).use(ICU);
  instance.init({
    ...getOptions(locale),
    resources,
  });
  return instance;
}

export function I18nProvider({
  children,
  locale,
  resources,
}: {
  children: React.ReactNode;
  locale: string;
  resources: Resource;
}) {
  const i18n = React.useMemo(
    () => createClientInstance({ locale, resources }),
    [locale, resources],
  );

  return (
    <I18nextProvider i18n={i18n} defaultNS={defaultNS}>
      {/* Feeds the locale to react-aria date/time components app-wide, so they
          don't each wrap their own provider. */}
      <LocaleProvider locale={locale}>{children}</LocaleProvider>
    </I18nextProvider>
  );
}

/**
 * Adds namespaces to the ones the surrounding I18nProvider already holds, so
 * the document carries each namespace once.
 */
export function I18nResourcesProvider({
  children,
  resources,
}: {
  children: React.ReactNode;
  resources: Resource;
}) {
  const { i18n: parent } = React.useContext(I18nContext);
  const i18n = React.useMemo(() => {
    const merged: Resource = { ...parent.store.data };
    for (const [lng, namespaces] of Object.entries(resources)) {
      merged[lng] = { ...merged[lng], ...namespaces };
    }
    return createClientInstance({ locale: parent.language, resources: merged });
  }, [parent, resources]);

  return (
    <I18nextProvider i18n={i18n} defaultNS={defaultNS}>
      {children}
    </I18nextProvider>
  );
}

export function Trans<Ns extends AppNamespace = "app">({
  ns,
  ...props
}: Omit<React.ComponentProps<typeof BaseTrans>, "ns" | "i18nKey"> & {
  ns?: Ns;
  i18nKey: TxKeyPath<Ns>;
}) {
  const namespace = ns ?? defaultNS;
  const { t } = useTranslation(namespace);
  return <BaseTrans ns={namespace} t={t} {...props} />;
}
