import { ShieldXIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import {
  PageSection,
  PageSectionContent,
  PageSectionGroup,
} from "@/components/page-layout";
import {
  SettingsPage,
  SettingsPageContent,
  SettingsPageHeader,
  SettingsPageTitle,
} from "@/components/settings-layout";
import { SelfManagedEmailsSwitch } from "@/features/webhook/components/self-managed-emails-switch";
import {
  loadSelfManagedParticipantEmails,
  loadWebhookAccess,
} from "@/features/webhook/loaders";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";
import { isFeatureEnabled } from "@/lib/feature-flags/server";

export default async function AdvancedSettingsPage() {
  if (!isFeatureEnabled("webhooks")) {
    notFound();
  }

  const access = await loadWebhookAccess();

  if (access === "denied") {
    return (
      <EmptyState className="h-full">
        <EmptyStateIcon>
          <ShieldXIcon />
        </EmptyStateIcon>
        <EmptyStateTitle>
          <Trans i18nKey="accessDenied" defaults="Access denied" />
        </EmptyStateTitle>
        <EmptyStateDescription>
          <Trans
            i18nKey="advancedSettingsOwnerOnly"
            defaults="Only the space owner can access advanced settings."
          />
        </EmptyStateDescription>
      </EmptyState>
    );
  }

  const needsUpgrade = access === "needs_upgrade";
  const isTurnedOn = await loadSelfManagedParticipantEmails();

  return (
    <SettingsPage>
      <SettingsPageHeader>
        <SettingsPageTitle>
          <Trans i18nKey="advanced" defaults="Advanced" />
        </SettingsPageTitle>
      </SettingsPageHeader>
      <SettingsPageContent>
        <PageSectionGroup>
          <PageSection variant="card">
            <PageSectionContent>
              <SelfManagedEmailsSwitch
                enabled={isTurnedOn}
                needsUpgrade={needsUpgrade}
              />
            </PageSectionContent>
          </PageSection>
        </PageSectionGroup>
      </SettingsPageContent>
    </SettingsPage>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("advanced", {
      defaultValue: "Advanced",
    }),
  };
}
