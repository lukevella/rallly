import type React from "react";
import { I18nResourcesProvider } from "@/i18n/client";
import { loadClientResources } from "@/i18n/client-resources";
import { getLocale } from "@/i18n/server/get-locale";

/**
 * What every route except the invite page needs on top of the root layout.
 * Each top level segment mounts it in its layout. The invite page leaves it
 * out, because the `app` translations are most of the document's weight.
 */
export async function AppProviders({
  children,
}: {
  children: React.ReactNode;
}) {
  const resources = await loadClientResources({
    locale: await getLocale(),
    ns: "app",
  });

  return (
    <I18nResourcesProvider resources={resources}>
      {children}
    </I18nResourcesProvider>
  );
}
