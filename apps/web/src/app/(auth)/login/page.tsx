import { absoluteUrl } from "@rallly/utils/absolute-url";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Trans } from "react-i18next/TransWithoutContext";
import { OIDCAutoSignIn } from "@/app/(auth)/login/components/oidc-auto-sign-in";
import { env } from "@/env";
import { LoginWithOIDC } from "@/features/auth/components/login-with-oidc";
import { OrDivider } from "@/features/auth/components/or-divider";
import { SSOProvider } from "@/features/auth/components/sso-provider";
import { getRegistrationEnabled } from "@/features/instance-settings/data";
import { loadOptionalGuestPollTitle } from "@/features/poll/loaders";
import { getManagedPollIdFromPath } from "@/features/poll/utils";
import { getTranslation } from "@/i18n/server";
import { authLib, getSessionState } from "@/lib/auth";
import { LAST_LOGIN_METHOD_COOKIE_NAME } from "@/lib/auth-config";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { AlreadyLoggedIn } from "../components/already-logged-in";
import {
  AuthPageContainer,
  AuthPageContent,
  AuthPageDescription,
  AuthPageHeader,
  AuthPageTitle,
} from "../components/auth-page";
import { AuthErrors } from "./components/auth-errors";
import { GuestPollDescription } from "./components/guest-poll-description";
import { LoginWithEmailForm } from "./components/login-email-form";

async function loadData() {
  const [isRegistrationEnabled, { t, i18n }, cookieStore] = await Promise.all([
    getRegistrationEnabled(),
    getTranslation(),
    cookies(),
  ]);

  return {
    isRegistrationEnabled,
    lastLoginMethod: cookieStore.get(LAST_LOGIN_METHOD_COOKIE_NAME)?.value,
    t,
    i18n,
  };
}

export default async function LoginPage(props: {
  searchParams?: Promise<{
    redirectTo?: string;
    error?: string;
  }>;
}) {
  const searchParams = await props.searchParams;

  // No automatic redirect to / — an automated redirect here is one leg of
  // the / ↔ /login redirect loop. The user must click through.
  // On "error" the session is unknown, so we fall through to the login
  // form rather than guess.
  const sessionState = await getSessionState();
  if (
    sessionState.status === "authenticated" &&
    !sessionState.session.user.isGuest
  ) {
    return <AlreadyLoggedIn redirectTo={searchParams?.redirectTo} />;
  }

  const guestPollId = getManagedPollIdFromPath(searchParams?.redirectTo);
  const [{ isRegistrationEnabled, lastLoginMethod, t, i18n }, guestPollTitle] =
    await Promise.all([
      loadData(),
      guestPollId ? loadOptionalGuestPollTitle(guestPollId) : null,
    ]);
  const isEmailLoginEnabled = isFeatureEnabled("emailLogin");

  const hasGoogleProvider = !!authLib.options.socialProviders.google;
  const hasMicrosoftProvider = !!authLib.options.socialProviders.microsoft;
  const hasOidc = !!authLib.options.plugins.find(
    (plugin) => plugin.id === "generic-oauth",
  );

  const hasSocialLogin = hasGoogleProvider || hasMicrosoftProvider;

  const hasAlternateLoginMethods = hasSocialLogin || hasOidc;

  // With a single method on offer there is nothing to choose between.
  const loginMethodCount = [
    isEmailLoginEnabled,
    hasOidc,
    hasGoogleProvider,
    hasMicrosoftProvider,
  ].filter(Boolean).length;
  const isLastUsed = (method: string) =>
    loginMethodCount > 1 && lastLoginMethod === method;

  const hasError = !!searchParams?.error;

  const shouldAutoSignIn =
    hasOidc && !hasError && !isEmailLoginEnabled && !hasSocialLogin;
  /**
   * If there is only one login method available, we should automatically redirect to the login page.
   */
  if (shouldAutoSignIn) {
    return <OIDCAutoSignIn />;
  }

  return (
    <AuthPageContainer>
      <AuthPageHeader>
        <AuthPageTitle>
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="loginTitle"
            defaults="Welcome"
          />
        </AuthPageTitle>
        <AuthPageDescription>
          {!isEmailLoginEnabled && !hasAlternateLoginMethods ? (
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="loginNotConfigured"
              defaults="Login is currently not configured."
            />
          ) : guestPollTitle ? (
            <GuestPollDescription
              title={guestPollTitle}
              isRegistrationEnabled={isRegistrationEnabled}
            />
          ) : isRegistrationEnabled ? (
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="loginOrSignUpDescription"
              defaults="Log in to your account or create a new one"
            />
          ) : (
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="loginDescription"
              defaults="Login to your account to continue"
            />
          )}
        </AuthPageDescription>
      </AuthPageHeader>
      <AuthPageContent>
        {isEmailLoginEnabled && (
          <LoginWithEmailForm
            isRegistrationEnabled={isRegistrationEnabled}
            isLastUsed={isLastUsed("email")}
          />
        )}
        {isEmailLoginEnabled && hasAlternateLoginMethods ? <OrDivider /> : null}
        <div className="grid gap-3">
          {hasOidc ? (
            <LoginWithOIDC
              name={env.OIDC_NAME}
              redirectTo={searchParams?.redirectTo}
              isLastUsed={isLastUsed("oidc")}
            />
          ) : null}
          {hasGoogleProvider ? (
            <SSOProvider
              providerId="google"
              name="Google"
              redirectTo={searchParams?.redirectTo}
              isLastUsed={isLastUsed("google")}
            />
          ) : null}
          {hasMicrosoftProvider ? (
            <SSOProvider
              providerId="microsoft"
              name="Microsoft"
              redirectTo={searchParams?.redirectTo}
              isLastUsed={isLastUsed("microsoft")}
            />
          ) : null}
        </div>
      </AuthPageContent>
      <AuthErrors />
    </AuthPageContainer>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("login"),
    alternates: {
      canonical: absoluteUrl("/login"),
    },
  };
}
