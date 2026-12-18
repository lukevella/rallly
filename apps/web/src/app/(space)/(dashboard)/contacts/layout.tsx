import type React from "react";
import {
  PageColumn,
  PageHeader,
  PageShell,
  PageTitle,
} from "@/components/page";
import { Trans } from "@/i18n/client";
import { ContactsTabs } from "./components/contacts-tabs";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <PageShell>
      <PageHeader>
        <PageColumn>
          <PageTitle>
            <Trans i18nKey="contacts" defaults="Contacts" />
          </PageTitle>
        </PageColumn>
      </PageHeader>
      <div className="mt-3 border-border border-b">
        <PageColumn>
          <ContactsTabs />
        </PageColumn>
      </div>
      {children}
    </PageShell>
  );
}
