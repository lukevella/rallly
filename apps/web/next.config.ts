// This file sets a custom webpack configuration to use your Next.js app
// with Sentry.
// https://nextjs.org/docs/api-reference/next.config.js/introduction
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import path from "node:path";
import createBundleAnalyzer from "@next/bundle-analyzer";
import { withCnTables } from "@rallly/ui/cn-build";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

const withBundleAnalyzer = createBundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

// The browser cannot read the Vercel URLs that absoluteUrl() falls back to, so
// links from a public page to the app would stay on the public origin.
if (
  process.env.NEXT_PUBLIC_SHARE_BASE_URL &&
  !process.env.NEXT_PUBLIC_BASE_URL
) {
  throw new Error(
    "NEXT_PUBLIC_SHARE_BASE_URL requires NEXT_PUBLIC_BASE_URL to be set.",
  );
}

const nextConfig: NextConfig = {
  allowedDevOrigins: [process.env.DEV_DOMAIN ?? "web.rallly.localhost"],
  experimental: {
    agentUpgrade: "security",
    staleTimes: {
      dynamic: 60,
    },
    // Public pages on their own origin are proxied here, so their actions
    // arrive with an Origin that does not match the host.
    serverActions: process.env.NEXT_PUBLIC_SHARE_BASE_URL
      ? {
          allowedOrigins: [
            new URL(process.env.NEXT_PUBLIC_SHARE_BASE_URL).host,
          ],
        }
      : undefined,
  },
  output:
    process.env.NEXT_PUBLIC_SELF_HOSTED === "true" ? "standalone" : undefined,
  productionBrowserSourceMaps: true,
  transpilePackages: [
    "@rallly/database",
    "@rallly/ui",
    "@rallly/tailwind-config",
    "@rallly/posthog",
    "@rallly/emails",
  ],
  // Cloud serves /_next/static from a CDN-cached host to keep the immutable
  // bundles off Vercel's bandwidth bill. Unset everywhere else.
  assetPrefix:
    process.env.NEXT_PUBLIC_ASSET_PREFIX ?? process.env.NEXT_PUBLIC_BASE_URL,
  // Loads chunks from that host as CORS requests instead of opaque no-cors
  // ones. Since the move, WebKit has kept broken cached copies of the opaque
  // chunks, which stops the page from hydrating. The asset host must send
  // Access-Control-Allow-Origin on every response, or no browser will run
  // the scripts. Without a prefix the chunks come from the base URL, which
  // sends no such header, so an instance opened on another host would break.
  crossOrigin: process.env.NEXT_PUBLIC_ASSET_PREFIX ? "anonymous" : undefined,
  webpack(config) {
    config.module.rules.push({
      test: /\.svg$/,
      use: ["@svgr/webpack"],
    });

    return config;
  },
  turbopack: {
    root: path.join(__dirname, "../.."),
    rules: {
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js",
      },
    },
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  // The public API host (https://api.rallly.co) serves the versioned API
  // without the app's `/api` prefix. Only `/v1` is exposed there: the rest of
  // `/api` stays app-host only, so a standalone API project can take over the
  // host later without inheriting them.
  async rewrites() {
    if (!process.env.API_BASE_URL) return [];
    // Next compares the request host without its port, so use hostname.
    const host = new URL(process.env.API_BASE_URL).hostname;
    return [
      {
        source: "/v1/:path*",
        has: [{ type: "host", value: host }],
        destination: "/api/v1/:path*",
      },
    ];
  },
  async redirects() {
    return [
      // Events are listed on the home page; keeps old links and their filters
      {
        source: "/events",
        destination: "/",
        permanent: false,
      },
      {
        source: "/support",
        destination: "https://support.rallly.co",
        permanent: true,
      },
      {
        source: "/profile",
        destination: "/settings/profile",
        permanent: true,
      },
      // Details, dates and settings used to be edited on separate pages.
      {
        source: "/poll/:urlId/:page(edit-details|edit-options|edit-settings)",
        destination: "/poll/:urlId/edit",
        permanent: true,
      },
      // The redesigned vote page was previewed here before it replaced the invite page.
      {
        source: "/invite/:urlId/vote",
        destination: "/invite/:urlId",
        permanent: false,
      },
      // Login and registration are a single flow on /login: entering an
      // unknown email creates an account on OTP verification. redirectTo
      // and other query params are passed through automatically.
      {
        source: "/register",
        destination: "/login",
        permanent: false,
      },
      // Old email unsubscribe links pointed to these routes — redirect to the new settings page
      {
        source: "/auth/disable-notifications",
        destination: "/settings/notifications",
        permanent: true,
      },
      {
        source: "/api/notifications/unsubscribe",
        destination: "/settings/notifications",
        permanent: true,
      },
      {
        source: "/api/auth/callback/oidc",
        destination: "/api/better-auth/callback/oidc",
        permanent: false,
      },
      {
        source: "/api/auth/callback/google",
        destination: "/api/better-auth/callback/google",
        permanent: false,
      },
      {
        source: "/api/auth/callback/microsoft-entra-id",
        destination: "/api/better-auth/callback/microsoft",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        // /api/storage sets its own CSP (sandbox + frame-ancestors) per
        // response; a config header for the same key would override it
        source: "/((?!api/storage).*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'",
          },
        ],
      },
      // Invite links can carry an edit token or invite code in the query. On
      // the share origin the browser would hand the full URL to the marketing
      // pages as the referrer.
      {
        source: "/invite/:path*",
        headers: [{ key: "Referrer-Policy", value: "strict-origin" }],
      },
      // Browser-cache the manifest and root icons; without this they default to
      // `max-age=0, must-revalidate` and are revalidated on every page load.
      {
        source: "/manifest.json",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
      {
        // Single-segment root files only, so content-hashed `/_next/static/*`
        // assets keep their immutable headers.
        source: "/:file([^/]+\\.(?:ico|png|svg|webp))",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
      },
      {
        source: "/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
      },
    ];
  },
  devIndicators:
    process.env.HIDE_DEV_INDICATOR === "true"
      ? false
      : {
          position: "bottom-right",
        },
};

const sentryWebpackPluginOptions = {
  // For all available options, see:
  // https://github.com/getsentry/sentry-webpack-plugin#options

  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  // Routes browser events through a same-origin rewrite so ad blockers don't
  // drop them. A fixed path rather than `true` because the proxy matcher in
  // src/proxy.ts must exclude it, and `true` picks a new path every build.
  tunnelRoute: "/z1tk88rw",
};

const withBundleAnalyzerConfig = withBundleAnalyzer(nextConfig);

// Make sure adding Sentry options is the last code to run before exporting, to
// ensure that your source maps include changes from all other Webpack plugins
export default withCnTables(
  process.env.NEXT_PUBLIC_SELF_HOSTED === "true"
    ? withBundleAnalyzerConfig
    : withSentryConfig(withBundleAnalyzerConfig, sentryWebpackPluginOptions),
);
