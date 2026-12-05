"use client";

import { Button } from "@rallly/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { ListFilterIcon, UsersIcon } from "lucide-react";
import { Trans, useTranslation } from "@/i18n/client";
import { useContactsNavigation } from "../client";
import { contactSourceFilterSchema } from "../schema";
import { ContactSourceIcon } from "./contact-source-label";

export function ContactsFilterMenu() {
  const { t } = useTranslation();
  const { source, setSource } = useContactsNavigation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="icon"
            aria-label={t("filter", { defaultValue: "Filter" })}
          />
        }
      >
        <ListFilterIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Trans i18nKey="contactsFilterSource" defaults="Source" />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={source}
              onValueChange={(value) =>
                setSource(contactSourceFilterSchema.parse(value))
              }
            >
              <DropdownMenuRadioItem value="all">
                <UsersIcon />
                <Trans i18nKey="contactsSourceFilterAll" defaults="All" />
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="manual">
                <ContactSourceIcon source="manual" />
                <Trans i18nKey="contactSourceManual" defaults="Manual" />
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="invite">
                <ContactSourceIcon source="invite" />
                <Trans i18nKey="contactSourceInvite" defaults="Invite" />
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
