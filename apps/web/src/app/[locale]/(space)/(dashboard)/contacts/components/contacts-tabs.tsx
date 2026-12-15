"use client";

import { usePathname, useRouter } from "next/navigation";
import React from "react";
import { PageNavTab } from "@/components/page-nav-tab";
import { Trans, useTranslation } from "@/i18n/client";

/** People and Groups, each its own page under the Contacts title. */
export function ContactsTabs() {
  const { t } = useTranslation();
  const router = useRouter();
  // Moves the underline on click instead of after the server responds.
  const [pathname, setOptimisticPathname] = React.useOptimistic(usePathname());
  const [, startTransition] = React.useTransition();
  const navigate = (href: string) => {
    startTransition(() => {
      setOptimisticPathname(href);
      router.push(href);
    });
  };
  const onGroups = pathname.endsWith("/groups");

  return (
    <nav
      aria-label={t("contacts", { defaultValue: "Contacts" })}
      className="mx-4 flex gap-6"
    >
      <PageNavTab href="/contacts" onNavigate={navigate} current={!onGroups}>
        <Trans i18nKey="contactsTabPeople" defaults="People" />
      </PageNavTab>
      <PageNavTab
        href="/contacts/groups"
        onNavigate={navigate}
        current={onGroups}
      >
        <Trans i18nKey="contactGroups" defaults="Groups" />
      </PageNavTab>
    </nav>
  );
}
