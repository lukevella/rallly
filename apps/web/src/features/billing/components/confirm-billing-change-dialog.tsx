"use client";

import { formatMinorUnitAmount } from "@rallly/billing/pricing";
import { buttonVariants } from "@rallly/ui";
import { Alert, AlertDescription, AlertTitle } from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPending,
  DialogTitle,
} from "@rallly/ui/dialog";
import { Skeleton } from "@rallly/ui/skeleton";
import { toast } from "@rallly/ui/sonner";
import { TriangleAlertIcon } from "lucide-react";
import React from "react";
import { RefreshOnFocus } from "@/components/refresh-on-focus";
import {
  applyBillingChangeAction,
  previewBillingChangeAction,
} from "@/features/billing/actions";
import type { BillingChange } from "@/features/billing/schema";
import { billingChangeSchema } from "@/features/billing/schema";
import { Trans } from "@/i18n/client";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { useSafeAction } from "@/lib/safe-action/client";

type Preview = {
  revision: string;
  change: BillingChange;
  amountDue: number;
  currency: string;
  prorationDate: number;
  priceIds: string[];
  pendingPayment: { paymentUrl: string | null } | null;
  endingApiPollLimit: number | null;
};

type Step =
  | { name: "loading" }
  | { name: "load_failed" }
  | { name: "rejected"; reason: "no_change" | "currency_unsupported" }
  | { name: "ready"; preview: Preview }
  | { name: "applying"; preview: Preview }
  | { name: "payment_failed"; paymentUrl: string | null };

function CompletePaymentLink({
  href,
  className,
}: {
  href: string;
  className?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      <Trans i18nKey="completePayment" defaults="Complete payment" />
    </a>
  );
}

function PreviewDetails({ preview }: { preview: Preview | null }) {
  const { locale } = useDateTimeConfig();

  return (
    <>
      <div
        aria-live="polite"
        aria-busy={!preview}
        className="flex items-center justify-between rounded-lg border p-3 text-sm"
      >
        <span className="text-muted-foreground">
          <Trans i18nKey="amountDueNow" defaults="Due today" />
        </span>
        {preview ? (
          <span className="font-medium tabular-nums">
            {formatMinorUnitAmount({
              amount: preview.amountDue,
              currency: preview.currency,
              locale,
            })}
          </span>
        ) : (
          <Skeleton className="h-5 w-16" />
        )}
      </div>
      {preview?.endingApiPollLimit ? (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>
            <Trans
              i18nKey="apiPollLimitEndsTitle"
              defaults="Your higher API limit ends now"
            />
          </AlertTitle>
          <AlertDescription>
            <Trans
              i18nKey="apiPollLimitEndsDescription"
              defaults="You still have the limit of {limit, number} polls a month from before your downgrade. It ends as soon as you confirm this change."
              values={{ limit: preview.endingApiPollLimit }}
            />
          </AlertDescription>
        </Alert>
      ) : null}
      {preview?.pendingPayment ? (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>
            <Trans
              i18nKey="billingChangeUnpaidTitle"
              defaults="An earlier change is not paid"
            />
          </AlertTitle>
          <AlertDescription>
            <p>
              <Trans
                i18nKey="billingChangeUnpaidDescription"
                defaults="If you confirm this change, the earlier change can be cancelled and its payment link can stop working."
              />
            </p>
            {preview.pendingPayment.paymentUrl ? (
              <CompletePaymentLink href={preview.pendingPayment.paymentUrl} />
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}

/**
 * The amount due for a change and the buttons that confirm it, for the end of
 * a dialog. Remount it with a `key` when the owner picks another change.
 */
export function BillingChangeConfirmation({
  change,
  revision,
  onSubmittedChange,
  onApplied,
  onClose,
}: {
  change: BillingChange;
  revision: string;
  /**
   * True from when the owner confirms, false again when they must confirm a
   * new preview. Keep this mounted and `change` as it is while true.
   */
  onSubmittedChange?: (isSubmitted: boolean) => void;
  onApplied: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = React.useState<Step>({ name: "loading" });
  const [outdated, setOutdated] = React.useState<
    "conflict" | "preview_expired" | null
  >(null);
  const [attempt, setAttempt] = React.useState(0);
  const { executeOrThrow: loadPreview } = useSafeAction(
    previewBillingChangeAction,
  );
  const { executeOrThrow: applyChange } = useSafeAction(
    applyBillingChangeAction,
  );
  // Set once the owner confirms. The page refresh after a change gives this
  // dialog a new revision, which must not start another preview.
  const isSubmitted = React.useRef(false);
  const isPaymentFailed = React.useRef(false);
  const seenRevision = React.useRef(revision);

  // Callers pass a new object on every render
  const changeKey = JSON.stringify(change);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt loads the preview again
  React.useEffect(() => {
    const isNewRevision = revision !== seenRevision.current;
    seenRevision.current = revision;
    if (isPaymentFailed.current) {
      // A page refresh alone also runs this effect, because it replaces the
      // translations and with them `loadPreview`. A new revision means the
      // invoice was paid, or the subscription changed another way. The page
      // shows the result, and this dialog would say nothing changed.
      if (isNewRevision) {
        onClose();
      }
      return;
    }
    if (isSubmitted.current) {
      return;
    }
    let isStale = false;
    const change = billingChangeSchema.parse(JSON.parse(changeKey));
    setStep({ name: "loading" });
    loadPreview({ revision, change }).then(
      (result) => {
        if (isStale) {
          return;
        }
        if (result.ok) {
          setStep({ name: "ready", preview: { ...result, change } });
        } else if (result.reason === "conflict") {
          // The refreshed page passes a new revision, which loads again
          setOutdated("conflict");
        } else {
          setStep({ name: "rejected", reason: result.reason });
        }
      },
      () => {
        if (!isStale) {
          setStep({ name: "load_failed" });
        }
      },
    );
    return () => {
      isStale = true;
    };
  }, [revision, changeKey, attempt, loadPreview]);

  const retry = () => {
    isSubmitted.current = false;
    onSubmittedChange?.(false);
    setStep({ name: "loading" });
    setAttempt((current) => current + 1);
  };

  const confirm = async (preview: Preview) => {
    isSubmitted.current = true;
    onSubmittedChange?.(true);
    setStep({ name: "applying", preview });
    let result: Awaited<ReturnType<typeof applyChange>>;
    try {
      result = await applyChange({
        revision: preview.revision,
        change: preview.change,
        prorationDate: preview.prorationDate,
        priceIds: preview.priceIds,
      });
    } catch {
      // useSafeAction reports the error. Stripe may have made the change, so
      // the owner sees a new preview before trying again.
      retry();
      return;
    }
    if (result.ok) {
      onApplied();
    } else if (result.reason === "payment_failed") {
      isPaymentFailed.current = true;
      setStep({ name: "payment_failed", paymentUrl: result.paymentUrl });
    } else if (
      result.reason === "conflict" ||
      result.reason === "preview_expired"
    ) {
      setOutdated(result.reason);
      retry();
    } else {
      setStep({ name: "rejected", reason: result.reason });
    }
  };

  if (step.name === "payment_failed") {
    return (
      <>
        {/* The change applies once the invoice is paid in the other tab */}
        <RefreshOnFocus />
        <Alert variant="error">
          <TriangleAlertIcon />
          <AlertTitle>
            <Trans
              i18nKey="billingChangePaymentFailedTitle"
              defaults="Payment failed"
            />
          </AlertTitle>
          <AlertDescription>
            {step.paymentUrl ? (
              <Trans
                i18nKey="billingChangePaymentFailedDescription"
                defaults="Your subscription has not changed. Complete the payment to make this change. If you start another billing change first, this payment can be cancelled."
              />
            ) : (
              <Trans
                i18nKey="billingChangePaymentFailedNoLinkDescription"
                defaults="Your subscription has not changed. Update your payment method and try again."
              />
            )}
          </AlertDescription>
        </Alert>
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="close" defaults="Close" />
          </DialogClose>
          {step.paymentUrl ? (
            <CompletePaymentLink
              href={step.paymentUrl}
              className={buttonVariants({ variant: "primary" })}
            />
          ) : null}
        </DialogFooter>
      </>
    );
  }

  if (step.name === "rejected" || step.name === "load_failed") {
    return (
      <>
        <Alert>
          <TriangleAlertIcon />
          <AlertDescription>
            {step.name === "load_failed" ? (
              <Trans
                i18nKey="billingChangeLoadFailed"
                defaults="The amount due could not be loaded."
              />
            ) : step.reason === "no_change" ? (
              <Trans
                i18nKey="billingChangeNoChange"
                defaults="Your subscription already has this change."
              />
            ) : (
              <Trans
                i18nKey="billingChangeCurrencyUnsupported"
                defaults="This change is not available in your currency. Contact support to make it."
              />
            )}
          </AlertDescription>
        </Alert>
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="close" defaults="Close" />
          </DialogClose>
          {step.name === "load_failed" ? (
            <Button variant="primary" onClick={retry}>
              <Trans i18nKey="tryAgain" defaults="Try again" />
            </Button>
          ) : null}
        </DialogFooter>
      </>
    );
  }

  const preview = step.name === "loading" ? null : step.preview;

  return (
    <>
      {outdated ? (
        <Alert variant="info">
          <AlertDescription>
            {outdated === "conflict" ? (
              <Trans
                i18nKey="billingChangeConflict"
                defaults="Your subscription has changed, or another change is in progress. Check the amount and confirm again."
              />
            ) : (
              <Trans
                i18nKey="billingChangePreviewExpired"
                defaults="The amount due was out of date and has been updated. Check the amount and confirm again."
              />
            )}
          </AlertDescription>
        </Alert>
      ) : null}
      <PreviewDetails preview={preview} />
      <DialogPending when={step.name === "applying"} />
      <DialogFooter>
        <DialogClose render={<Button />}>
          <Trans i18nKey="cancel" defaults="Cancel" />
        </DialogClose>
        <Button
          variant="primary"
          disabled={!preview}
          loading={step.name === "applying"}
          onClick={() => {
            if (step.name === "ready") {
              void confirm(step.preview);
            }
          }}
        >
          {preview && preview.amountDue > 0 ? (
            <Trans i18nKey="confirmAndPay" defaults="Confirm and pay" />
          ) : (
            <Trans i18nKey="confirm" defaults="Confirm" />
          )}
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * Previews one billing change, then applies it when the owner confirms the
 * amount due. The children say what the change does. `revision` is that of
 * the subscription on the page (see `getBillingRevision`).
 */
export function ConfirmBillingChangeDialog({
  change,
  revision,
  successMessage,
  children,
  ...dialogProps
}: Omit<DialogProps, "children"> & {
  change: BillingChange;
  revision: string;
  successMessage: string;
  children: React.ReactNode;
}) {
  const close = () => dialogProps.onOpenChange?.(false);

  return (
    <Dialog {...dialogProps}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            <Trans
              i18nKey="confirmBillingChangeTitle"
              defaults="Confirm billing change"
            />
          </DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>
        <BillingChangeConfirmation
          change={change}
          revision={revision}
          onClose={close}
          onApplied={() => {
            close();
            toast.success(successMessage);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
