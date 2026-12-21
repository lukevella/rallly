"use client";

import languages from "@rallly/languages";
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
import type { InviteFrameAnalytics } from "./analytics";
import { captureFrameEvent } from "./analytics";

/**
 * The page's theme and language, for this browser only. A signed-in viewer's
 * account language is left alone: the cookie takes precedence when rendering.
 */
export function InviteSettingsMenu({
  analytics,
}: {
  analytics: InviteFrameAnalytics;
}) {
  const { t } = useTranslation("invite");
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
        <LanguageSubmenu analytics={analytics} />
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
        <Trans ns="invite" i18nKey="theme" defaults="Theme" />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="system">
            <MonitorIcon />
            <Trans ns="invite" i18nKey="themeSystem" defaults="System" />
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">
            <SunIcon />
            <Trans ns="invite" i18nKey="themeLight" defaults="Light" />
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <MoonIcon />
            <Trans ns="invite" i18nKey="themeDark" defaults="Dark" />
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function LanguageSubmenu({ analytics }: { analytics: InviteFrameAnalytics }) {
  const { locale } = useLocale();
  const router = useRouter();
  const [, startTransition] = React.useTransition();

  return (
    <DropdownMenuSub
      onOpenChange={(open) => {
        if (open) {
          captureFrameEvent(analytics, "language_select_open", { locale });
        }
      }}
    >
      <DropdownMenuSubTrigger>
        <LanguagesIcon />
        <Trans ns="invite" i18nKey="language" defaults="Language" />
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-[min(360px,var(--available-height))] overflow-y-auto overscroll-contain">
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(nextLocale: string) => {
            if (nextLocale === locale) {
              return;
            }
            setLocaleCookie(nextLocale);
            captureFrameEvent(analytics, "language_change", {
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
