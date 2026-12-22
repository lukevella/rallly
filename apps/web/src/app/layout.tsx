import "./globals.css";

import { Toaster } from "@rallly/ui/sonner";
import { TooltipProvider } from "@rallly/ui/tooltip";
import { domAnimation, LazyMotion } from "motion/react";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type React from "react";
import { Suspense } from "react";
import { PostHogSessionInit } from "@/app/components/posthog-init";
import { SkipNavLink } from "@/components/skip-nav-link";
import { BrandingProvider } from "@/features/branding/client";
import { getInstanceBrandingConfig } from "@/features/branding/data";
import { InstancePolicyProvider } from "@/features/instance-policy/client";
import { loadInstancePolicy } from "@/features/instance-policy/loaders";
import { I18nProvider } from "@/i18n/client";
import { loadClientResources } from "@/i18n/client-resources";
import { getLocale } from "@/i18n/server/get-locale";
import { assetLoadReportScript } from "@/lib/asset-load-report";
import { chunkRegistrationLogScript } from "@/lib/chunk-registration-log";
import { TimeZoneSync } from "@/lib/datetime/timezone-sync";
import { FeatureFlagsProvider } from "@/lib/feature-flags/client";
import { featureFlagConfig } from "@/lib/feature-flags/config";
import { QueryProvider } from "@/lib/query-provider";
import { ThemeProvider } from "@/lib/theme";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  // The optical size axis carries Inter Display; see globals.css.
  axes: ["opsz"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

// The locale comes from a cookie, so no page can be prerendered. Without this
// the build still tries each one, running its database and Stripe reads.
export const dynamic = "force-dynamic";

async function loadData(locale: string) {
  const [brandingConfig, instancePolicy, resources] = await Promise.all([
    getInstanceBrandingConfig(),
    loadInstancePolicy(),
    // Only what every route needs. The rest comes from AppProviders, which
    // the invite route leaves out.
    loadClientResources({ locale, ns: "invite" }),
  ]);

  return {
    resources,
    brandingConfig,
    instancePolicy,
  };
}

export default async function Root({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getLocale();
  const { brandingConfig, instancePolicy, resources } = await loadData(locale);

  const brandingStyles = {
    "--primary-light": brandingConfig.primaryColor.light,
    "--primary-light-foreground": brandingConfig.primaryColor.lightForeground,
    "--primary-dark": brandingConfig.primaryColor.dark,
    "--primary-dark-foreground": brandingConfig.primaryColor.darkForeground,
  } as React.CSSProperties;

  // Only cloud serves chunks from a separate host; see next.config.ts.
  const assetPrefix = process.env.NEXT_PUBLIC_ASSET_PREFIX;

  return (
    <html
      lang={locale}
      className={inter.className}
      suppressHydrationWarning={true}
      style={brandingStyles}
    >
      <head>
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: static diagnostics script with no user input
          dangerouslySetInnerHTML={{ __html: chunkRegistrationLogScript }}
        />
        {assetPrefix ? (
          <script
            // biome-ignore lint/security/noDangerouslySetInnerHtml: static diagnostics script built from build-time config
            dangerouslySetInnerHTML={{
              __html: assetLoadReportScript(assetPrefix),
            }}
          />
        ) : null}
      </head>
      <body>
        <ThemeProvider>
          <FeatureFlagsProvider value={featureFlagConfig}>
            <InstancePolicyProvider value={instancePolicy}>
              <BrandingProvider value={brandingConfig}>
                <Toaster />
                {/* Keyed so a language change remounts the app: form state seeded
                    from the old locale's defaults must not survive it. */}
                <I18nProvider
                  key={locale}
                  locale={locale}
                  resources={resources}
                >
                  <QueryProvider>
                    <LazyMotion features={domAnimation}>
                      <SkipNavLink />
                      <TimeZoneSync>
                        <TooltipProvider>
                          <Suspense>
                            <PostHogSessionInit>{children}</PostHogSessionInit>
                          </Suspense>
                        </TooltipProvider>
                      </TimeZoneSync>
                    </LazyMotion>
                  </QueryProvider>
                </I18nProvider>
              </BrandingProvider>
            </InstancePolicyProvider>
          </FeatureFlagsProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const brandingConfig = await getInstanceBrandingConfig();

  return {
    title: {
      template: "%s",
      default: brandingConfig.appName,
    },
  };
}
