import { buttonVariants, cn } from "@rallly/ui";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Trans } from "react-i18next/TransWithoutContext";

import { getRegistrationEnabled } from "@/features/instance-settings/data";
import { getTranslation } from "@/i18n/server";
import { redirectIfLoggedIn } from "@/lib/auth";
import { VERIFICATION_EMAIL_COOKIE_NAME } from "@/lib/auth-config";
import {
  AuthPageContainer,
  AuthPageContent,
  AuthPageDescription,
  AuthPageHeader,
  AuthPageTitle,
} from "../../components/auth-page";
import { LinkWithRedirectTo } from "../../components/link-with-redirect-to";
import { OTPForm } from "./components/otp-form";

export default async function VerifyPage() {
  await redirectIfLoggedIn();
  const { t, i18n } = await getTranslation();
  const email = (await cookies()).get(VERIFICATION_EMAIL_COOKIE_NAME)?.value;
  if (!email) {
    redirect("/login");
  }

  const isRegistrationEnabled = await getRegistrationEnabled();

  return (
    <AuthPageContainer>
      <AuthPageHeader>
        <AuthPageTitle>
          <Trans
            t={t}
            i18n={i18n}
            ns="app"
            i18nKey="checkYourEmail"
            defaults="Check your email"
          />
        </AuthPageTitle>
        <AuthPageDescription>
          {isRegistrationEnabled ? (
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="otpSentDescription"
              defaults="We've sent a 6-digit code to <b>{email}</b>."
              values={{ email }}
              components={{
                b: <strong className="font-medium text-foreground" />,
              }}
            />
          ) : (
            <Trans
              t={t}
              i18n={i18n}
              ns="app"
              i18nKey="loginVerifyCheckEmail"
              defaults="If an account exists with this email, you will receive a verification code at <b>{email}</b>"
              values={{ email }}
              components={{
                b: <strong className="font-medium text-foreground" />,
              }}
            />
          )}
        </AuthPageDescription>
      </AuthPageHeader>
      <AuthPageContent>
        <OTPForm
          email={email}
          mode={isRegistrationEnabled ? "sign-in" : "email-verification"}
        />
        <LinkWithRedirectTo
          href="/login"
          className={cn(
            buttonVariants({ size: "xl", variant: "link" }),
            "w-full text-foreground",
          )}
        >
          <Trans t={t} i18n={i18n} ns="app" i18nKey="back" defaults="Back" />
        </LinkWithRedirectTo>
      </AuthPageContent>
    </AuthPageContainer>
  );
}

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const params = await props.params;
  const { t } = await getTranslation(params.locale);
  return {
    title: t("checkYourEmail", {
      ns: "app",
      defaultValue: "Check your email",
    }),
  };
}
