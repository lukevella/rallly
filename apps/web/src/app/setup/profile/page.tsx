import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ProfileForm } from "@/app/setup/components/profile-form";
import { SetupShell } from "@/app/setup/components/setup-shell";
import { getSetupDoneHref, getSetupStepHref } from "@/app/setup/steps";
import { OnboardingHeading } from "@/components/onboarding-shell";
import { loadOptionalOwnedSpace } from "@/features/space/loaders";
import { loadUser } from "@/features/user/loaders";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";
import { getDeviceDateTimeConfig } from "@/lib/datetime/server";

type SearchParams = Promise<{ redirectTo?: string }>;

async function ProfileStep({ searchParams }: { searchParams: SearchParams }) {
  const [user, space, device, { redirectTo }] = await Promise.all([
    loadUser(),
    loadOptionalOwnedSpace(),
    // Prefill from the device: the timeZone cookie tracks the browser's zone
    // on every visit, and the format cookie holds a per-device choice.
    getDeviceDateTimeConfig(),
    searchParams,
  ]);

  if (user.name && space) {
    redirect(getSetupDoneHref(redirectTo));
  }

  return (
    <SetupShell step="profile" email={user.email}>
      <OnboardingHeading
        title={
          <Trans i18nKey="setupWelcomeTitle" defaults="Welcome to Rallly" />
        }
        description={
          <Trans
            i18nKey="setupFinishAccount"
            defaults="Let's finish setting up your account."
          />
        }
      />
      <ProfileForm
        defaultName={user.name}
        defaultTimeZone={user.timeZone ?? device.timeZone}
        defaultTimeFormat={user.timeFormat ?? device.timeFormat}
        // Accounts that predate onboarding may already own a space and only
        // be here for a name; they're done once it's saved.
        nextHref={
          space
            ? getSetupDoneHref(redirectTo)
            : getSetupStepHref("space", redirectTo)
        }
      />
    </SetupShell>
  );
}

export default function ProfileStepPage(props: { searchParams: SearchParams }) {
  return (
    <Suspense>
      <ProfileStep searchParams={props.searchParams} />
    </Suspense>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("setupAccountTitle", { defaultValue: "Set up your account" }),
  };
}
