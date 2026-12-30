"use client";

import type { ApiPollTier } from "@rallly/billing/pricing";
import {
  API_POLL_TIERS,
  apiPollTierLimits,
  formatMinorUnitAmount,
  INCLUDED_API_POLLS,
  parseApiPollTier,
} from "@rallly/billing/pricing";
import { posthog } from "@rallly/posthog/client";
import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  useDialog,
} from "@rallly/ui/dialog";
import { RadioGroup } from "@rallly/ui/radio-group";
import { toast } from "@rallly/ui/sonner";
import React from "react";
import { BillingChangeConfirmation } from "@/features/billing/components/confirm-billing-change-dialog";
import { PlanRadioGroupItem } from "@/features/billing/components/plan-radio-group-item";
import type { BillingInterval } from "@/features/billing/schema";
import { Trans, useTranslation } from "@/i18n/client";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { Time } from "@/lib/datetime/time";

const INCLUDED = "included";

type TierPrices = {
  currency: string;
  interval: BillingInterval;
  /** In the currency's minor unit; null for a tier not sold in it. */
  amounts: Record<ApiPollTier, number | null>;
};

type ApiPollTierFormProps = {
  /** Null when the space has only the polls included with Pro. */
  currentTier: ApiPollTier | null;
  prices: TierPrices;
  /** The limit a downgrade made now would keep, and until when. */
  keptOnDowngrade: { limit: number; until: Date } | null;
  revision: string;
};

const getLimit = (tier: ApiPollTier | null) =>
  tier ? apiPollTierLimits[tier] : INCLUDED_API_POLLS;

function TierLimit({ tier }: { tier: ApiPollTier | null }) {
  return (
    <Trans
      i18nKey="apiPollTierOption"
      defaults="{limit, number} polls per month"
      values={{ limit: getLimit(tier) }}
    />
  );
}

function SummaryRow({
  label,
  children,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

function TierOption({
  tier,
  prices,
  disabled,
}: {
  tier: ApiPollTier;
  prices: TierPrices;
  disabled: boolean;
}) {
  const { locale } = useDateTimeConfig();
  const amount = prices.amounts[tier];
  const title = <TierLimit tier={tier} />;

  if (amount === null) {
    return (
      <PlanRadioGroupItem
        value={tier}
        title={title}
        disabled
        price={
          <Trans
            i18nKey="apiPollTierCurrencyUnsupported"
            defaults="Not available in {currency}"
            values={{ currency: prices.currency.toUpperCase() }}
          />
        }
      />
    );
  }

  return (
    <PlanRadioGroupItem
      value={tier}
      title={title}
      disabled={disabled}
      price={formatMinorUnitAmount({
        amount,
        currency: prices.currency,
        locale,
      })}
      priceLabel={
        prices.interval === "year" ? (
          <Trans i18nKey="apiPollTierPerYear" defaults="/year" />
        ) : (
          <Trans i18nKey="apiPollTierPerMonth" defaults="/month" />
        )
      }
    />
  );
}

function ApiPollTierForm({
  currentTier,
  prices,
  keptOnDowngrade,
  revision,
  onClose,
}: ApiPollTierFormProps & { onClose: () => void }) {
  const { t } = useTranslation();
  const titleId = React.useId();
  // Opens on the next tier up, so the amount due shows without a click
  const [selected, setSelected] = React.useState<string>(
    () =>
      API_POLL_TIERS.find(
        (tier) =>
          getLimit(tier) > getLimit(currentTier) &&
          prices.amounts[tier] !== null,
      ) ??
      currentTier ??
      INCLUDED,
  );
  // The page refresh after a change makes the selected tier the current one
  // while the confirmation still has a result to show.
  const [isSubmitted, setIsSubmitted] = React.useState(false);

  const selectedTier = parseApiPollTier(selected);
  const newLimit = getLimit(selectedTier);
  const isDowngrade = newLimit < getLimit(currentTier);
  const hasChange = isSubmitted || selectedTier !== currentTier;

  return (
    <div className="grid md:grid-cols-2">
      <div className="flex flex-col gap-4 p-4 sm:p-6">
        <DialogHeader className="pr-9 md:pr-0">
          <DialogTitle id={titleId}>
            <Trans
              i18nKey="apiPollTierDialogTitle"
              defaults="Choose an API poll tier"
            />
          </DialogTitle>
        </DialogHeader>
        <RadioGroup
          aria-labelledby={titleId}
          value={selected}
          onValueChange={(value) => setSelected(String(value))}
        >
          <PlanRadioGroupItem
            value={INCLUDED}
            title={<TierLimit tier={null} />}
            price={
              <Trans
                i18nKey="apiPollTierIncludedPrice"
                defaults="Included with Pro"
              />
            }
            disabled={isSubmitted}
          />
          {API_POLL_TIERS.map((tier) => (
            <TierOption
              key={tier}
              tier={tier}
              prices={prices}
              disabled={isSubmitted}
            />
          ))}
        </RadioGroup>
        <p className="text-muted-foreground text-sm">
          <Trans
            i18nKey="apiPollTierContact"
            defaults="Need more? <a>Contact us</a>"
            components={{
              a: (
                <a
                  href="mailto:support@rallly.co"
                  className="text-primary underline-offset-4 hover:underline"
                />
              ),
            }}
          />
        </p>
      </div>
      <div className="flex flex-col gap-4 bg-gray-100 p-4 *:data-[slot=dialog-footer]:mt-auto sm:p-6 dark:bg-gray-900">
        <h3 className="font-medium text-base tracking-tight md:pr-9">
          <Trans i18nKey="apiPollTierSummary" defaults="Summary" />
        </h3>
        <dl className="space-y-2 text-sm">
          <SummaryRow
            label={
              <Trans
                i18nKey="apiPollTierSummaryCurrent"
                defaults="Current tier"
              />
            }
          >
            <TierLimit tier={currentTier} />
          </SummaryRow>
          <SummaryRow
            label={
              <Trans i18nKey="apiPollTierSummaryNew" defaults="New tier" />
            }
          >
            {hasChange ? <TierLimit tier={selectedTier} /> : "–"}
          </SummaryRow>
        </dl>
        {isDowngrade && keptOnDowngrade ? (
          <p className="text-muted-foreground text-sm">
            <Trans
              i18nKey="apiPollTierConfirmDowngrade"
              defaults="You keep {keptLimit, number} API polls per month until <date />. After that, your tier has {limit, number}."
              values={{ keptLimit: keptOnDowngrade.limit, limit: newLimit }}
              components={{
                date: <Time value={keptOnDowngrade.until} preset="dateLong" />,
              }}
            />
          </p>
        ) : null}
        {hasChange ? (
          <BillingChangeConfirmation
            key={selected}
            change={{ type: "api_tier", tier: selectedTier }}
            revision={revision}
            onSubmittedChange={setIsSubmitted}
            onClose={onClose}
            onApplied={() => {
              onClose();
              toast.success(
                t("apiPollTierChanged", {
                  defaultValue: "API poll tier changed",
                }),
              );
            }}
          />
        ) : (
          <DialogFooter>
            <DialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </DialogClose>
            <Button variant="primary" disabled>
              <Trans i18nKey="confirm" defaults="Confirm" />
            </Button>
          </DialogFooter>
        )}
      </div>
    </div>
  );
}

/**
 * Opens the tiers with the amount due for the selected one. Without `form`
 * the subscription cannot change, and the page says why beside the button.
 * `revision` is that of the subscription on the page, also without `form`.
 */
export function ApiPollTierDialog({
  hasAddon,
  form,
  revision,
}: {
  hasAddon: boolean;
  form: ApiPollTierFormProps | null;
  revision: string | null;
}) {
  const dialog = useDialog();
  const [lastForm, setLastForm] = React.useState(form);
  if (form && form !== lastForm) {
    setLastForm(form);
  }
  // A refresh that fails to load the prices must not take the open dialog
  // away: it can hold the only link to pay for a declined change.
  const shownForm = form ?? (lastForm?.revision === revision ? lastForm : null);

  const isOpen = dialog.dialogProps.open;
  const { dismiss } = dialog;
  // biome-ignore lint/correctness/useExhaustiveDependencies: dismiss is new on every render
  React.useEffect(() => {
    if (isOpen && !shownForm) {
      dismiss();
    }
  }, [isOpen, shownForm]);

  return (
    <Dialog {...dialog.dialogProps}>
      <DialogTrigger
        render={
          <Button
            variant={hasAddon ? "default" : "primary"}
            disabled={!form}
            onClick={() => {
              posthog?.capture("api_poll_quota:change_tier_click");
            }}
          />
        }
      >
        {hasAddon ? (
          <Trans i18nKey="apiPollTierChange" defaults="Change tier" />
        ) : (
          <Trans i18nKey="upgrade" defaults="Upgrade" />
        )}
      </DialogTrigger>
      {shownForm ? (
        <DialogContent size="3xl" className="*:data-[slot=dialog-scroller]:p-0">
          <ApiPollTierForm {...shownForm} onClose={dialog.dismiss} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
