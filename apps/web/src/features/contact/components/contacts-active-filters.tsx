"use client";

import { XIcon } from "lucide-react";
import { Trans, useTranslation } from "@/i18n/client";
import { useContactsNavigation } from "../client";
import { ContactSourceIcon, ContactSourceLabel } from "./contact-source-label";

/** A pill per active filter, each with its own way to clear it. */
export function ContactsActiveFilters() {
  const { t } = useTranslation();
  const { source, setSource } = useContactsNavigation();

  if (source === "all") {
    return null;
  }

  return (
    <ul
      aria-label={t("contactsActiveFilters", {
        defaultValue: "Active filters",
      })}
      className="flex flex-wrap gap-2 px-4 pb-3"
    >
      <li className="inline-flex h-9 items-center gap-1.5 rounded-full border border-input bg-background ps-4 pe-1.5 text-sm">
        <span className="text-muted-foreground">
          <Trans i18nKey="contactsFilterSource" defaults="Source" />:
        </span>
        <ContactSourceIcon source={source} className="size-4" />
        <ContactSourceLabel source={source} />
        <button
          type="button"
          onClick={() => setSource("all")}
          aria-label={t("contactsRemoveSourceFilter", {
            defaultValue: "Remove source filter",
          })}
          className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <XIcon className="size-4" />
        </button>
      </li>
    </ul>
  );
}
