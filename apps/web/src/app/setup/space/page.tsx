import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SetupShell } from "@/app/setup/components/setup-shell";
import { SpaceForm } from "@/app/setup/components/space-form";
import { getSetupDoneHref, getSetupStepHref } from "@/app/setup/steps";
import { OnboardingHeading } from "@/components/onboarding-shell";
import { loadOptionalOwnedSpace } from "@/features/space/loaders";
import { loadUser } from "@/features/user/loaders";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";

type SearchParams = Promise<{ redirectTo?: string }>;

async function SpaceStep({ searchParams }: { searchParams: SearchParams }) {
  const [user, space, { redirectTo }] = await Promise.all([
    loadUser(),
    loadOptionalOwnedSpace(),
    searchParams,
  ]);

  if (!user.name) {
    redirect(getSetupStepHref("profile", redirectTo));
  }

  // Also how a successful submit moves on: the action refreshes this page.
  if (space) {
    redirect(getSetupDoneHref(redirectTo));
  }

  return (
    <SetupShell step="space" email={user.email}>
      <OnboardingHeading
        title={<Trans i18nKey="setupSpaceTitle" defaults="Create your space" />}
        description={
          <Trans
            i18nKey="setupSpaceIntro"
            defaults="Everything you schedule lives in one place."
          />
        }
      />
      <SpaceForm
        email={user.email}
        backHref={getSetupStepHref("profile", redirectTo)}
      />
    </SetupShell>
  );
}

export default function SpaceStepPage(props: { searchParams: SearchParams }) {
  return (
    <Suspense>
      <SpaceStep searchParams={props.searchParams} />
    </Suspense>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("setupAccountTitle", { defaultValue: "Set up your account" }),
  };
}
