"use client";

import { Button } from "@rallly/ui/button";
import { toast } from "@rallly/ui/sonner";
import { useRouter } from "next/navigation";
import { acceptInviteAction } from "@/features/space/member/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export const AcceptInviteButton = ({ spaceId }: { spaceId: string }) => {
  const { t } = useTranslation();
  const router = useRouter();
  // Accepting deletes the invite, so the action response re-renders this
  // route as a 404 and unmounts the button. Hook-level callbacks would not
  // run after the unmount, so the result is handled at the call site.
  const acceptInvite = useSafeAction(acceptInviteAction);

  const handleAccept = async () => {
    let data: Awaited<ReturnType<typeof acceptInvite.executeOrThrow>>;
    try {
      data = await acceptInvite.executeOrThrow({ spaceId });
    } catch {
      // useSafeAction reports the error.
      return;
    }

    if (data.ok) {
      toast.success(
        t("acceptInviteSuccess", {
          defaultValue: "Successfully joined the space!",
        }),
      );
      router.push("/");
      return;
    }

    switch (data.reason) {
      case "INVITE_NOT_FOUND":
        toast.error(
          t("acceptInviteNotFound", {
            defaultValue: "This invite is no longer valid",
          }),
        );
        break;
      case "NOT_ENOUGH_SEATS":
        toast.error(
          t("acceptInviteNotEnoughSeats", {
            defaultValue:
              "There are not enough seats available to join this space",
          }),
        );
        break;
    }
  };

  return (
    <Button
      variant="primary"
      onClick={handleAccept}
      loading={acceptInvite.isPending}
    >
      <Trans i18nKey="acceptInvite" defaults="Accept invite" />
    </Button>
  );
};
