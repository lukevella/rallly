import { Alert, AlertDescription, AlertTitle } from "@rallly/ui/alert";
import { TriangleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Link } from "@/components/link";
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
import { getSelfManagedEmailsDocsPath } from "@/features/webhook/constants";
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
                    defaults="If you don't send them, participants can miss invites, confirmations and schedule changes. Before you turn this on, <a>see which webhook events to handle</a>."
                    components={{
                      a: (
                        <Link
                          className="text-link"
                          href={getSelfManagedEmailsDocsPath()}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      ),
                    }}
                  />
                </AlertDescription>
              </Alert>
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
