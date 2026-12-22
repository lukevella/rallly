"use client";

import { Button } from "@rallly/ui/button";
import { useRouter } from "next/navigation";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { registerForEventAction } from "@/features/scheduled-event/actions";
import { Trans } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

export function RsvpOneClickRegister({
  eventId,
  name,
  email,
  image,
}: {
  eventId: string;
  name: string;
  email: string;
  image?: string;
}) {
  const router = useRouter();
  const register = useSafeAction(registerForEventAction);

  const handleRegister = async () => {
    const data = await register
      .executeOrThrow({ eventId })
      // useSafeAction reports the error
      .catch(() => null);
    if (data && !data.ok) {
      // If the event closed or filled up, the refreshed page says so.
      router.refresh();
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <OptimizedAvatarImage src={image} name={name} size="md" />
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground text-sm">{name}</p>
          <p className="truncate text-muted-foreground text-sm">{email}</p>
        </div>
      </div>
      <Button
        size="lg"
        variant="primary"
        loading={register.isPending}
        onClick={handleRegister}
      >
        <Trans i18nKey="rsvpOneClickRegister" defaults="One-click register" />
      </Button>
    </div>
  );
}
