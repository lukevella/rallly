"use client";

import { Alert, AlertDescription } from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useDialog,
} from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { InfoIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { unlinkSignInAccountAction } from "@/features/user/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { signOut } from "@/lib/auth-client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { buildSafeRedirectUrl } from "@/lib/utils/redirect";

export function UnlinkSignInAccountButton({
  accountId,
  providerName,
  email,
}: {
  accountId: string;
  providerName: string;
  email: string;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const dialog = useDialog();
  const isCalendarsEnabled = useFeatureFlag("calendars");

  const unlink = useSafeAction(unlinkSignInAccountAction);
  const needsFreshSession = unlink.result.data?.ok === false;

  return (
    <Dialog
      {...dialog.dialogProps}
      onOpenChange={(open) => {
        dialog.dialogProps.onOpenChange(open);
        if (!open) {
          unlink.reset();
        }
      }}
    >
      <Button onClick={() => dialog.trigger()}>
        <Trans i18nKey="remove" defaults="Remove" />
      </Button>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            <Trans
              i18nKey="removeSignInAccountTitle"
              defaults="Remove sign-in account"
            />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="removeSignInAccountDescription"
              defaults="You will not be able to sign in with this {provider} account. You can still sign in with a code sent to {email}."
              values={{ provider: providerName, email }}
            />{" "}
            {isCalendarsEnabled ? (
              <Trans
                i18nKey="removeSignInAccountCalendarsNote"
                defaults="Connected calendars are not affected."
              />
            ) : null}
          </DialogDescription>
        </DialogHeader>
        {needsFreshSession ? (
          <Alert>
            <InfoIcon />
            <AlertDescription>
              <Trans
                i18nKey="removeSignInAccountSessionNotFresh"
                defaults="For your security, sign in again before you remove this account."
              />
            </AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </DialogClose>
          {needsFreshSession ? (
            <Button
              variant="primary"
              onClick={async () => {
                await signOut();
                router.push(
                  buildSafeRedirectUrl({
                    destination: "/login",
                    returnUrl: "/settings/security",
                  }),
                );
              }}
            >
              <Trans i18nKey="signInAgain" defaults="Sign in again" />
            </Button>
          ) : (
            <Button
              variant="destructive"
              loading={unlink.isPending}
              onClick={async () => {
                // Handled at the call site, not in hook callbacks: the page
                // refresh removes this account's row, and hook callbacks do
                // not run after unmount.
                let result: Awaited<ReturnType<typeof unlink.executeOrThrow>>;
                try {
                  result = await unlink.executeOrThrow({ accountId });
                } catch {
                  // useSafeAction reports the error.
                  return;
                }
                if (!result.ok) {
                  return;
                }
                dialog.dismiss();
                toast.success(
                  t("signInAccountRemoved", {
                    defaultValue: "Sign-in account removed",
                  }),
                );
              }}
            >
              <Trans i18nKey="remove" defaults="Remove" />
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
