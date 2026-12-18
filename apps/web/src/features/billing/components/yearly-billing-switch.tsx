"use client";

import { Switch } from "@rallly/ui/switch";
import { BadgePercentIcon } from "lucide-react";
import React from "react";
import { Trans } from "@/i18n/client";

export function YearlyBillingSwitch({
  checked,
  onCheckedChange,
  yearlyPrice,
  savings,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  yearlyPrice: string;
  savings: string;
}) {
  const id = React.useId();
  return (
    <label
      htmlFor={id}
      className="relative flex select-none items-start justify-between gap-4 overflow-hidden rounded-lg bg-gray-50 p-4 ring ring-button-outline ring-inset hover:bg-gray-100 dark:bg-gray-700/50 dark:hover:bg-gray-700"
    >
      <BadgePercentIcon className="pointer-events-none absolute -top-5 right-16 size-24 opacity-5" />

      <div className="flex-1">
        <div className="text-sm">
          <Trans i18nKey="yearlyBilling" defaults="Yearly billing" />
        </div>
        <div className="mt-1 text-muted-foreground text-sm">
          <Trans
            defaults="{yearlyPrice} per year, save {savings}."
            i18nKey="yearlyBillingDescription"
            values={{ yearlyPrice, savings }}
          />
        </div>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} id={id} />
    </label>
  );
}
