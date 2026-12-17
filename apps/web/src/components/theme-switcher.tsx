"use client";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@rallly/ui/segmented-control";
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import React from "react";
import { useTranslation } from "@/i18n/client";
import { useTheme } from "@/lib/theme";

export function ThemeSwitcher() {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  // next-themes reads localStorage during the first client render, which
  // the server can't know — show no selection until mounted so hydration
  // matches. The empty string (not undefined) keeps the group controlled
  // for its whole life.
  const [isMounted, setIsMounted] = React.useState(false);
  React.useEffect(() => {
    setIsMounted(true);
  }, []);

  return (
    <SegmentedControl
      aria-label={t("theme", { defaultValue: "Theme" })}
      value={isMounted ? (theme ?? "") : ""}
      onValueChange={(value) => setTheme(value as string)}
    >
      <SegmentedControlItem
        value="system"
        className="px-2 font-medium text-sm"
        aria-label={t("themeSystem", { defaultValue: "System" })}
      >
        <MonitorIcon className="size-4" />
      </SegmentedControlItem>
      <SegmentedControlItem
        value="light"
        className="px-2 font-medium text-sm"
        aria-label={t("themeLight", { defaultValue: "Light" })}
      >
        <SunIcon className="size-4" />
      </SegmentedControlItem>
      <SegmentedControlItem
        value="dark"
        className="px-2 font-medium text-sm"
        aria-label={t("themeDark", { defaultValue: "Dark" })}
      >
        <MoonIcon className="size-4" />
      </SegmentedControlItem>
    </SegmentedControl>
  );
}
