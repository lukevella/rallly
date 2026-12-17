import type React from "react";
import type { SetupStep } from "@/app/setup/steps";
import { setupSteps } from "@/app/setup/steps";
import {
  OnboardingContent,
  OnboardingFooter,
  OnboardingHeader,
  OnboardingShell,
  OnboardingSteps,
} from "@/components/onboarding-shell";
import { Logo } from "@/features/branding/components/logo";
import { SignedInFooter } from "@/features/user/components/signed-in-footer";

export function SetupShell({
  step,
  email,
  children,
}: {
  step: SetupStep;
  email: string;
  children?: React.ReactNode;
}) {
  return (
    <OnboardingShell>
      <OnboardingHeader logo={<Logo size="sm" />}>
        <OnboardingSteps
          current={setupSteps.indexOf(step) + 1}
          total={setupSteps.length}
        />
      </OnboardingHeader>
      <OnboardingContent>{children}</OnboardingContent>
      <OnboardingFooter>
        <SignedInFooter email={email} />
      </OnboardingFooter>
    </OnboardingShell>
  );
}
