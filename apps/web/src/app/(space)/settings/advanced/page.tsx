import { Alert, AlertDescription, AlertTitle } from "@rallly/ui/alert";
import { TriangleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Link } from "@/components/link";
import {
  PageSection,
  PageSectionContent,
  PageSectionDescription,
  PageSectionGroup,
  PageSectionHeader,
  PageSectionTitle,
} from "@/components/page-layout";
import {
  SettingsPage,
  SettingsPageContent,
  SettingsPageHeader,
  SettingsPageTitle,
} from "@/components/settings-layout";
import { SelfManagedEmailsList } from "@/features/webhook/components/self-managed-emails-list";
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
              {/* The setting has no effect without Pro, so a space that
                  downgraded sees it off. */}
              <SelfManagedEmailsSwitch
                enabled={isTurnedOn && !needsUpgrade}
                needsUpgrade={needsUpgrade}
              />
              <Alert variant="warning">
                <TriangleAlertIcon />
                <AlertTitle>
                  <Trans
                    i18nKey="selfManagedEmailsWarningTitle"
                    defaults="Participants rely on these emails"
                  />
                </AlertTitle>
                <AlertDescription>
                  <Trans
                    i18nKey="selfManagedEmailsWarning"
                    defaults="Rallly doesn't check that you send them. Before you turn this on, <a>add a webhook</a> that handles every event below."
                    components={{
                      a: (
                        <Link className="text-link" href="/settings/webhooks" />
                      ),
                    }}
                  />
                </AlertDescription>
              </Alert>
            </PageSectionContent>
          </PageSection>
          <PageSection variant="card">
            <PageSectionHeader>
              <PageSectionTitle>
                <Trans
                  i18nKey="selfManagedEmailsEvents"
                  defaults="Events to handle"
                />
              </PageSectionTitle>
              <PageSectionDescription>
                <Trans
                  i18nKey="selfManagedEmailsEventsDescription"
                  defaults="Each email Rallly stops sending, and the webhook event that tells you to send your own"
                />
              </PageSectionDescription>
            </PageSectionHeader>
            <PageSectionContent>
              <SelfManagedEmailsList />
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
