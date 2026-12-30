"use client";

import { RadioGroupItem } from "@rallly/ui/radio-group";
import React from "react";

/**
 * One plan in a plan picker (pay wall, onboarding, API tiers). The radio is
 * named by its title: Base UI routes `id` to a hidden, aria-hidden input, so
 * the label's htmlFor alone would leave the visible radio nameless.
 */
export function PlanRadioGroupItem({
  value,
  title,
  price,
  priceLabel,
  disabled,
}: {
  value: string;
  title: React.ReactNode;
  price: React.ReactNode;
  priceLabel?: React.ReactNode;
  disabled?: boolean;
}) {
  const id = React.useId();
  const titleId = React.useId();
  const priceId = React.useId();
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-popover-border p-4 transition-colors has-data-disabled:cursor-not-allowed has-data-checked:border-primary has-data-checked:bg-primary/5 has-data-disabled:text-muted-foreground has-data-checked:ring-primary"
    >
      <RadioGroupItem
        value={value}
        id={id}
        disabled={disabled}
        aria-labelledby={titleId}
        aria-describedby={priceId}
      />
      <div className="flex-1">
        <h3 id={titleId} className="font-medium text-sm">
          {title}
        </h3>
      </div>
      <div id={priceId} className="flex items-baseline gap-1">
        <p className="font-medium text-sm">{price}</p>
        {priceLabel && (
          <p className="text-muted-foreground text-xs">{priceLabel}</p>
        )}
      </div>
    </label>
  );
}
