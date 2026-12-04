"use client";

import { posthog } from "@rallly/posthog/client";
import { Button } from "@rallly/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@rallly/ui/command";
import { useDialog } from "@rallly/ui/dialog";
import { useSidebar } from "@rallly/ui/sidebar";
import { SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import React from "react";
import { useSettingsMenu } from "@/features/navigation/client";
import { SEARCH_QUERY_MAX_LENGTH } from "@/features/navigation/constants";
import { Trans, useTranslation } from "@/i18n/client";
import { CommandGlobalShortcut } from "./command-menu/command-global-shortcut";
import { ShortcutHint } from "./command-menu/search-button";

/**
 * Search across the settings pages and the settings on them. With an empty
 * query it lists the pages; typing also matches individual settings, so a
 * setting is found by its own name rather than the page it lives on.
 */
export function SettingsSearch() {
  const { t } = useTranslation();
  const router = useRouter();
  const groups = useSettingsMenu();
  const { setOpenMobile } = useSidebar();
  const { trigger, dismiss, dialogProps } = useDialog();
  const [search, setSearch] = React.useState("");
  const query = search.trim();
  // useDialog only refocuses a trigger it holds a ref to, and the search has
  // two (button, shortcut), so remember whatever had focus on open.
  const returnFocusRef = React.useRef<HTMLElement | null>(null);
  const isOpen = dialogProps.open;

  const open = React.useCallback(() => {
    if (!isOpen) {
      returnFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
    trigger();
  }, [trigger, isOpen]);

  const close = React.useCallback(() => {
    dismiss();
    returnFocusRef.current?.focus();
  }, [dismiss]);

  // Start each opening from an empty input
  React.useEffect(() => {
    if (!isOpen) {
      setSearch("");
    }
  }, [isOpen]);

  const handleSelect = (href: string, type: "page" | "setting") => {
    posthog?.capture("settings_search:item_select", { type });
    dismiss();
    setOpenMobile(false);
    router.push(href);
  };

  return (
    <>
      <CommandGlobalShortcut trigger={open} />
      <Button
        variant="default"
        className="w-full justify-start text-muted-foreground"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={open}
      >
        <SearchIcon />
        <Trans i18nKey="searchSettings" defaults="Search settings" />
        <span className="ml-auto text-xs">
          <ShortcutHint />
        </span>
      </Button>
      <CommandDialog
        open={dialogProps.open}
        onOpenChange={(nextOpen) => (nextOpen ? open() : close())}
        title={<Trans i18nKey="searchSettings" defaults="Search settings" />}
        description={
          <Trans
            i18nKey="searchSettingsDescription"
            defaults="Find a settings page or setting"
          />
        }
      >
        <CommandInput
          autoFocus={true}
          value={search}
          onValueChange={setSearch}
          maxLength={SEARCH_QUERY_MAX_LENGTH}
          placeholder={t("searchSettingsPlaceholder", {
            defaultValue: "Search settings...",
          })}
        />
        <CommandList className="max-h-[min(480px,60vh)]">
          <CommandEmpty>
            <Trans i18nKey="commandMenuNoResults" defaults="No results" />
          </CommandEmpty>
          {groups.map((group) => (
            <CommandGroup key={group.id} heading={group.title}>
              {group.pages.map((page) => (
                <React.Fragment key={page.id}>
                  <CommandItem
                    value={`page:${page.id}`}
                    keywords={[page.label]}
                    onSelect={() => handleSelect(page.href, "page")}
                  >
                    <page.icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{page.label}</span>
                  </CommandItem>
                  {/* Listing every setting up front would bury the pages;
                      they only join the list once there is something to
                      match. */}
                  {query
                    ? page.sections.map((section) => (
                        <CommandItem
                          key={section.id}
                          value={`setting:${page.id}:${section.id}`}
                          keywords={[section.label]}
                          onSelect={() => handleSelect(page.href, "setting")}
                        >
                          <page.icon className="size-4 shrink-0 text-muted-foreground" />
                          <span className="truncate">{section.label}</span>
                          <CommandShortcut className="tracking-normal">
                            {page.label}
                          </CommandShortcut>
                        </CommandItem>
                      ))
                    : null}
                </React.Fragment>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
