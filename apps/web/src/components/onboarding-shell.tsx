import { cn } from "@rallly/ui";
import type React from "react";
import { Trans } from "@/i18n/client";

/**
 * Full-page frame for multi-step flows. Compose it from the parts below:
 *
 * <OnboardingShell>
 *   <OnboardingHeader logo={…}><OnboardingSteps current={1} total={3} /></OnboardingHeader>
 *   <OnboardingContent>
 *     <OnboardingHeading title="…" description="…" />
 *     …form…
 *   </OnboardingContent>
 *   <OnboardingFooter>…</OnboardingFooter>
 * </OnboardingShell>
 */
export function OnboardingShell({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">{children}</div>
  );
}

export function OnboardingHeader({
  logo,
  children,
}: {
  logo: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-background px-6 py-5">
      {logo}
      {children}
    </header>
  );
}

export function OnboardingSteps({
  current,
  total,
}: {
  current: number;
  total: number;
}) {
  return (
    <div className="flex items-center gap-4">
      <div className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => {
          const step = index + 1;
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: steps are positional
              key={index}
              className={cn("size-1.5 rounded-full", {
                "bg-primary": step < current,
                "bg-foreground": step === current,
                "bg-gray-200 dark:bg-gray-700": step > current,
              })}
            />
          );
        })}
      </div>
      <p className="text-muted-foreground text-sm tabular-nums">
        <Trans
          i18nKey="onboardingStepProgress"
          defaults="Step {current} of {total}"
          values={{ current, total }}
        />
      </p>
    </div>
  );
}

export function OnboardingContent({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      // Top-anchored, not vertically centred: the title stays put from step
      // to step however tall each step's form is.
      className="flex-1 overflow-y-auto px-6 pt-12 pb-10 sm:pt-[16vh]"
    >
      <div
        className={cn(
          "mx-auto w-full max-w-md space-y-8",
          // Onboarding forms are the only thing on the page, so their
          // controls get more room than the app's dense default (h-9). Height
          // only: text stays on the app's type scale.
          "[&_[data-slot=input-group]]:h-10 [&_[data-slot=input]]:h-10 [&_[data-slot=input]]:px-3 [&_[data-slot=segmented-control]]:h-10 [&_[data-slot=select-trigger]]:h-10 [&_[data-slot=select-trigger]]:px-3",
          className,
        )}
      >
        {children}
      </div>
    </main>
  );
}

export function OnboardingHeading({
  title,
  description,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <h1 className="text-balance font-medium text-2xl tracking-tight">
        {title}
      </h1>
      {description ? (
        <p className="text-pretty text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
}

export function OnboardingActions({
  children,
}: {
  children?: React.ReactNode;
}) {
  return <div className="flex items-center gap-2 pt-2">{children}</div>;
}

export function OnboardingFooter({ children }: { children?: React.ReactNode }) {
  return <footer className="flex justify-center px-6 py-8">{children}</footer>;
}
