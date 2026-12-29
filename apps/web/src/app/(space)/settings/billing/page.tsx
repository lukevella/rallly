import { ShieldXIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import {
  SettingsPage,
  SettingsPageContent,
  SettingsPageDescription,
  SettingsPageHeader,
  SettingsPageTitle,
} from "@/components/settings-layout";
import { BillingFlashAlert } from "@/features/billing/components/billing-flash-alert";
import {
  loadPaymentMethods,
  loadSubscriptionOverview,
} from "@/features/billing/loaders";
import { loadActiveSpace, loadSeatUsage } from "@/features/space/loaders";
import { defineAbilityForMember } from "@/features/space/member/ability";
import { loadOptionalUser, loadUser } from "@/features/user/loaders";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { HobbyPlanCard } from "./components/hobby-plan-card";
import { PaymentAndBillingCard } from "./components/payment-and-billing-card";
import { ProPlanCard } from "./components/pro-plan-card";
import { SupportCard } from "./components/support-card";

export default async function BillingSettingsPage() {
  if (!isFeatureEnabled("billing")) {
    notFound();
  }

  const user = await loadUser();

  const space = await loadActiveSpace();

  const ability = defineAbilityForMember({
    user: { id: user.id },
    space: { id: space.id, ownerId: space.ownerId, role: space.role },
  });

  if (!ability.can("manage", "Billing")) {
    return (
      <EmptyState className="h-full">
        <EmptyStateIcon>
          <ShieldXIcon />
        </EmptyStateIcon>
        <EmptyStateTitle>
          <Trans i18nKey="accessDenied" defaults="Access denied" />
        </EmptyStateTitle>
        <EmptyStateDescription>
          <Trans
            i18nKey="ownerPermissionsRequired"
            defaults="Only space owners can access billing settings."
          />
        </EmptyStateDescription>
      </EmptyState>
    );
  }

  // Database fresh: the session snapshot can predate the customer ID the
  // checkout webhook writes.
  const [overview, seatUsage, paymentMethods, billingUser] = await Promise.all([
    loadSubscriptionOverview(),
    loadSeatUsage(),
    loadPaymentMethods(),
    loadOptionalUser(),
  ]);

  return (
    <SettingsPage>
      <SettingsPageHeader>
        <SettingsPageTitle>
          <Trans i18nKey="billing" defaults="Billing" />
        </SettingsPageTitle>
        <SettingsPageDescription>
          <Trans
            i18nKey="billingDescription"
            defaults="Manage your billing information and subscription."
          />
        </SettingsPageDescription>
      </SettingsPageHeader>
      <SettingsPageContent>
        <div className="space-y-4">
          {overview?.subscription.active ? (
            <ProPlanCard
              amount={overview.subscription.amount}
              discountPercentOff={overview.subscription.discountPercentOff}
              discountAmountOff={overview.subscription.discountAmountOff}
              currency={overview.subscription.currency}
              interval={overview.subscription.interval}
              seats={overview.subscription.quantity}
              usedSeats={seatUsage.used}
              status={overview.subscription.status}
              cancelAtPeriodEnd={overview.subscription.cancelAtPeriodEnd}
              periodEnd={overview.subscription.periodEnd}
              earlySupporter={overview.earlySupporter}
              listPrice={overview.listPrice}
              switchToYearly={overview.switchToYearly}
              inAppChanges={overview.inAppChanges}
              canResume={overview.canResume}
            />
          ) : (
            <HobbyPlanCard />
          )}
          <BillingFlashAlert />
          {overview && billingUser?.customerId ? (
            <PaymentAndBillingCard paymentMethods={paymentMethods} />
          ) : null}
          <SupportCard />
        </div>
      </SettingsPageContent>
    </SettingsPage>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("billingSettings", {
      defaultValue: "Billing settings",
    }),
    description: t("billingSettingsDescription", {
      defaultValue:
        "View and manage your space's subscription and billing information.",
    }),
  };
}
