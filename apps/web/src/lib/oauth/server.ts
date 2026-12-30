import "server-only";

import { zValidator } from "@hono/zod-validator";
import { createLogger } from "@rallly/logger";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import type { Context } from "hono";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { handle } from "hono/vercel";
import * as z from "zod";
import { FLASH_MAX_AGE, flashCookieName } from "@/lib/flash/constants";
import { validateRedirectUrl } from "@/lib/utils/redirect";
import { OAUTH_FLASH_KEY } from "./constants";
import { OAuth2RequestError, OAuthConnectionRefusedError } from "./errors";
import { generateCodeVerifier, generateState } from "./oauth2";
import type { CreateOAuthOptions } from "./types";

const logger = createLogger("oauth");

// The query string is whatever the caller made of it, so only values shaped
// like an error code are kept.
function readProviderError(error?: string, description?: string) {
  return {
    providerError: error && /^[a-z_]{1,64}$/.test(error) ? error : undefined,
    // Microsoft's `error` is often just `access_denied`. The AADSTS number at
    // the start of its description is what tells a cancel from a policy that
    // needs an administrator.
    providerErrorCode: description?.match(/^AADSTS\d{1,10}/)?.[0],
  };
}

export function OAuthIntegration<T extends string>(
  options: CreateOAuthOptions<T>,
) {
  const {
    basePath,
    getIntegration,
    onEvent,
    cookieConfig = {
      prefix: "oauth.",
      maxAge: 600, // 10 minutes
      secure: true,
      sameSite: "lax",
    },
  } = options;

  const { prefix = "oauth.", ...cookieOptions } = cookieConfig;
  const CODE_VERIFIER = `${prefix}code-verifier`;
  const REDIRECT_TO = `${prefix}redirect-to`;
  const STATE = `${prefix}state`;
  // Marks a browser that started an admin consent grant, so a decline that
  // comes back with `error` alone is told apart from a user declining an
  // ordinary connect.
  const ADMIN_CONSENT = `${prefix}admin-consent`;

  // Outcome travels as a one-shot flash (`lib/flash`), not a query param, so
  // a reload of the landing page never replays the toast.
  const setOutcome = (
    c: Context,
    outcome:
      | { connected: string }
      | { adminConsent: string }
      | { error: string; integrationId: string },
  ) => {
    let value: string;
    if ("connected" in outcome) {
      value = `connected:${outcome.connected}`;
    } else if ("adminConsent" in outcome) {
      value = `admin_consent:${outcome.adminConsent}`;
    } else {
      value = `error:${outcome.error}:${outcome.integrationId}`;
    }
    setCookie(c, flashCookieName(OAUTH_FLASH_KEY), value, {
      httpOnly: false,
      secure: cookieOptions.secure,
      sameSite: "lax",
      maxAge: FLASH_MAX_AGE,
      path: "/",
    });
  };

  const app = new Hono().basePath(basePath);

  // Create schema with available provider names
  const validateParams = zValidator(
    "param",
    z.object({
      id: z.string(),
    }),
  );

  // Authorization endpoint
  app.get("/auth/:id", validateParams, async (c) => {
    try {
      const { id } = c.req.valid("param");

      const integration = await getIntegration({
        integrationId: id as T,
        callbackUrl: absoluteUrl(`${basePath}/callback/${id}`),
        flow: "connect",
      });

      if (!integration) {
        return c.json({ error: `${id} integration not configured` }, 500);
      }

      const state = generateState();
      const codeVerifier = generateCodeVerifier();
      const redirectTo = validateRedirectUrl(c.req.query("redirect")) || "/";

      const authorizationUrl = integration.getAuthorizationUrl(
        state,
        codeVerifier,
      );

      deleteCookie(c, ADMIN_CONSENT, { path: "/" });

      // Set secure cookies
      setCookie(c, STATE, state, {
        httpOnly: true,
        secure: cookieOptions.secure,
        sameSite: cookieOptions.sameSite,
        maxAge: cookieOptions.maxAge,
        path: "/",
      });

      setCookie(c, CODE_VERIFIER, codeVerifier, {
        httpOnly: true,
        secure: cookieOptions.secure,
        sameSite: cookieOptions.sameSite,
        maxAge: cookieOptions.maxAge,
        path: "/",
      });

      setCookie(c, REDIRECT_TO, redirectTo, {
        httpOnly: true,
        secure: cookieOptions.secure,
        sameSite: cookieOptions.sameSite,
        maxAge: cookieOptions.maxAge,
        path: "/",
      });

      await onEvent?.({ type: "connection_start", integrationId: id as T });

      return c.redirect(authorizationUrl.toString());
    } catch (error) {
      logger.error({ error }, "OAuth auth initiation failed");

      return c.json({ error: "Failed to initiate OAuth connection" }, 404);
    }
  });

  // A link a user hands to their administrator when their organization does
  // not let users approve apps themselves. It carries no session: the
  // administrator need not have a Rallly account.
  app.get("/admin-consent/:id", validateParams, async (c) => {
    try {
      const { id } = c.req.valid("param");

      const integration = await getIntegration({
        integrationId: id as T,
        callbackUrl: absoluteUrl(`${basePath}/callback/${id}`),
        flow: "admin_consent",
      });

      if (!integration?.getAdminConsentUrl) {
        return c.json({ error: `${id} does not support admin consent` }, 404);
      }

      const state = generateState();
      const redirectTo = validateRedirectUrl(c.req.query("redirect")) || "/";

      setCookie(c, STATE, state, {
        httpOnly: true,
        secure: cookieOptions.secure,
        sameSite: cookieOptions.sameSite,
        maxAge: cookieOptions.maxAge,
        path: "/",
      });

      setCookie(c, REDIRECT_TO, redirectTo, {
        httpOnly: true,
        secure: cookieOptions.secure,
        sameSite: cookieOptions.sameSite,
        maxAge: cookieOptions.maxAge,
        path: "/",
      });

      setCookie(c, ADMIN_CONSENT, id, {
        httpOnly: true,
        secure: cookieOptions.secure,
        sameSite: cookieOptions.sameSite,
        maxAge: cookieOptions.maxAge,
        path: "/",
      });

      return c.redirect(integration.getAdminConsentUrl(state).toString());
    } catch (error) {
      logger.error({ error }, "Admin consent initiation failed");

      return c.json({ error: "Failed to initiate admin consent" }, 404);
    }
  });

  // OAuth callback endpoint
  app.get("/callback/:id", validateParams, async (c) => {
    // Set once the id is known to name an integration, so a made up one is
    // never reported.
    let integrationId: T | null = null;
    try {
      const { id } = c.req.valid("param");
      // Microsoft sets `admin_consent=True` on a decline too, next to `error`,
      // so on its own it only says which flow came back.
      const hasAdminConsentParam =
        c.req.query("admin_consent")?.toLowerCase() === "true";
      const isAdminConsent =
        hasAdminConsentParam || getCookie(c, ADMIN_CONSENT) === id;
      const isAdminConsentGranted =
        hasAdminConsentParam && !c.req.query("error");

      const integration = await getIntegration({
        integrationId: id as T,
        callbackUrl: absoluteUrl(`${basePath}/callback/${id}`),
        flow: isAdminConsent ? "admin_consent" : "connect",
      });

      if (!integration || (isAdminConsent && !integration.getAdminConsentUrl)) {
        return c.json({ error: `${id} integration not configured` }, 404);
      }
      integrationId = id as T;

      const code = c.req.query("code");
      const state = c.req.query("state");
      const storedState = getCookie(c, STATE);
      const codeVerifier = getCookie(c, CODE_VERIFIER);
      const storedRedirect = getCookie(c, REDIRECT_TO) || "/";

      const redirectTo = validateRedirectUrl(storedRedirect) || "/";
      const isStateValid = !!state && !!storedState && state === storedState;
      const providerError = readProviderError(
        c.req.query("error"),
        c.req.query("error_description"),
      );

      // The return leg of an admin consent grant carries no code; the
      // administrator's own sign in was never meant to create a connection.
      if (isAdminConsent) {
        deleteCookie(c, ADMIN_CONSENT, { path: "/" });
        if (isStateValid && isAdminConsentGranted) {
          setOutcome(c, { adminConsent: id });
          await onEvent?.({ type: "admin_consent_complete", integrationId });
        } else {
          const reason = isStateValid
            ? "admin_consent_denied"
            : "invalid_request";
          setOutcome(c, { error: reason, integrationId: id });
          await onEvent?.({
            type: "admin_consent_fail",
            integrationId,
            reason,
            ...providerError,
          });
        }
        return c.redirect(new URL(redirectTo, absoluteUrl()).toString());
      }

      // Validate OAuth callback parameters
      if (!code || !isStateValid || !codeVerifier) {
        setOutcome(c, { error: "invalid_request", integrationId: id });
        await onEvent?.({
          type: "connection_fail",
          integrationId,
          reason:
            isStateValid && c.req.query("error")
              ? "provider_refused"
              : "invalid_request",
          ...providerError,
        });
        return c.redirect(new URL(redirectTo, absoluteUrl()).toString());
      }

      // Exchange code for tokens
      const tokens = await integration.exchangeCode(code, codeVerifier);

      const userInfo = await integration.getUserInfo(tokens);

      await integration.onConnect?.({
        providerAccountId: userInfo.id,
        userInfo,
        provider: integration.provider,
        tokens,
      });

      setOutcome(c, { connected: id });
      await onEvent?.({ type: "connection_complete", integrationId });
      return c.redirect(new URL(redirectTo, absoluteUrl()).toString());
    } catch (error) {
      const refusal =
        error instanceof OAuthConnectionRefusedError ? error.reason : null;
      if (refusal) {
        logger.warn({ reason: refusal }, "OAuth connection refused");
      } else {
        logger.error({ error }, "OAuth connection failed");
      }

      const redirectTo = getCookie(c, REDIRECT_TO) || "/";
      const reason = refusal ?? "connection_failed";
      setOutcome(c, {
        error: reason,
        integrationId: c.req.param("id") ?? "",
      });
      if (integrationId) {
        await onEvent?.({
          type: "connection_fail",
          integrationId,
          reason,
          ...(error instanceof OAuth2RequestError
            ? readProviderError(error.code, error.description)
            : {}),
        });
      }
      return c.redirect(new URL(redirectTo, absoluteUrl()).toString());
    }
  });

  return {
    handler: handle(app),
  };
}
