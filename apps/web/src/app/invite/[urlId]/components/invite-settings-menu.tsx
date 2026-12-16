"use client";

import languages from "@rallly/languages";
import { posthog } from "@rallly/posthog/client";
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
import { LanguageFlag } from "@rallly/ui/language-select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import {
  LanguagesIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
  SunMoonIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import React from "react";
import { Trans, useTranslation } from "@/i18n/client";
import { setLocaleCookie, useLocale } from "@/lib/locale/client";
import { useTheme } from "@/lib/theme";

/**
 * The page's theme and language, for this browser only. A signed-in viewer's
 * account language is left alone: the cookie takes precedence when rendering.
 */
export function InviteSettingsMenu({ pollId }: { pollId: string }) {
  const { t } = useTranslation();
  const label = t("settings", { defaultValue: "Settings" });

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={label}
                />
              }
            />
          }
        >
          <SettingsIcon />
        </TooltipTrigger>
        <TooltipContent className="text-xs">{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="min-w-40">
        <ThemeSubmenu />
        <LanguageSubmenu pollId={pollId} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThemeSubmenu() {
  const { theme, setTheme } = useTheme();

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <SunMoonIcon />
        <Trans i18nKey="theme" defaults="Theme" />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="system">
            <MonitorIcon />
            <Trans i18nKey="themeSystem" defaults="System" />
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">
            <SunIcon />
            <Trans i18nKey="themeLight" defaults="Light" />
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <MoonIcon />
            <Trans i18nKey="themeDark" defaults="Dark" />
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function LanguageSubmenu({ pollId }: { pollId: string }) {
  const { locale } = useLocale();
  const router = useRouter();
  const [, startTransition] = React.useTransition();

  return (
    <DropdownMenuSub
      onOpenChange={(open) => {
        if (open) {
          posthog?.capture("poll_vote:language_select_open", {
            poll_id: pollId,
            locale,
          });
        }
      }}
    >
      <DropdownMenuSubTrigger>
        <LanguagesIcon />
        <Trans i18nKey="language" defaults="Language" />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-[min(360px,var(--available-height))] overflow-y-auto overscroll-contain">
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(nextLocale: string) => {
            if (nextLocale === locale) {
              return;
            }
            setLocaleCookie(nextLocale);
            posthog?.capture("poll_vote:language_change", {
              poll_id: pollId,
              from: locale,
              to: nextLocale,
            });
            startTransition(() => router.refresh());
          }}
        >
          {Object.entries(languages).map(([code, name]) => (
            <DropdownMenuRadioItem key={code} value={code} label={name}>
              <LanguageFlag code={code} />
              <span lang={code}>{name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
