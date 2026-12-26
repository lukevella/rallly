"use client";
import { Button } from "@rallly/ui/button";
import { toast } from "@rallly/ui/sonner";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { cancelAccountDeletionAction } from "../actions";

export function CancelAccountDeletionButton() {
  const { t } = useTranslation();
  const cancelAccountDeletion = useSafeAction(cancelAccountDeletionAction);

  return (
    <Button
      loading={cancelAccountDeletion.isPending}
      onClick={async () => {
        // Handled at the call site, not in hook callbacks: the page refresh
        // replaces this button, and hook callbacks do not run after unmount.
        try {
          await cancelAccountDeletion.executeOrThrow();
        } catch {
          // useSafeAction reports the error.
          return;
        }
        toast.success(
          t("accountDeletionCancelled", {
            defaultValue: "Your account is no longer scheduled for deletion",
          }),
        );
      }}
    >
      <Trans i18nKey="cancelAccountDeletion" defaults="Cancel deletion" />
    </Button>
  );
}
