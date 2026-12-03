import { ContactRoundIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import {
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitle,
} from "@/components/page";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";
import { isFeatureEnabled } from "@/lib/feature-flags/server";

export default function Page() {
  if (!isFeatureEnabled("contacts")) {
    notFound();
  }

  return (
    <PageShell>
      <PageHeader>
        <PageColumn>
          <PageTitle>
            <Trans i18nKey="contacts" defaults="Contacts" />
          </PageTitle>
        </PageColumn>
      </PageHeader>
      <PageContent className="pt-2">
        <PageColumn className="pb-8">
          <EmptyState className="h-96">
            <EmptyStateIcon>
              <ContactRoundIcon />
            </EmptyStateIcon>
            <EmptyStateTitle>
              <Trans
                i18nKey="contactsEmptyStateTitle"
                defaults="No contacts yet"
              />
            </EmptyStateTitle>
            <EmptyStateDescription>
              <Trans
                i18nKey="contactsEmptyStateDescription"
                defaults="Save the people you schedule with so you can invite them to a poll in a couple of clicks. Contacts are shared with everyone in this space."
              />
            </EmptyStateDescription>
          </EmptyState>
        </PageColumn>
      </PageContent>
    </PageShell>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("contacts", { defaultValue: "Contacts" }),
  };
}
