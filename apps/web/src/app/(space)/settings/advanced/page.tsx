import type { Metadata } from "next";
import { notFound } from "next/navigation";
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

export default async function AdvancedSettingsPage() {
  const access = await loadWebhookAccess();

  if (access === "denied") {
    notFound();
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
