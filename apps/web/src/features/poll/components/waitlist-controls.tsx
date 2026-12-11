"use client";

import { Button } from "@rallly/ui/button";
import { useRouter } from "next/navigation";
import * as React from "react";
import {
  runBallotAction,
  useBallotErrorMessage,
} from "@/features/poll/invite/client";
import { changeWaitlistAction } from "@/features/poll/participant/actions";
import { Trans, useTranslation } from "@/i18n/client";

export function WaitlistControls({
  participantId,
  token,
  options,
  waitingOptionIds,
  canRespond,
  deadline,
}: {
  participantId?: string;
  token?: string;
  options: { id: string; label: string; full: boolean; confirmed: boolean }[];
  waitingOptionIds: string[];
  canRespond: boolean;
  deadline: Date | null;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const errorMessage = useBallotErrorMessage();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [expired, setExpired] = React.useState(
    () => !!deadline && deadline.getTime() <= Date.now(),
  );

  React.useEffect(() => {
    if (!deadline) {
      setExpired(false);
      return;
    }
    const remaining = deadline.getTime() - Date.now();
    setExpired(remaining <= 0);
    if (remaining <= 0) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const left = deadline.getTime() - Date.now();
      if (left <= 0) setExpired(true);
      else timer = setTimeout(check, Math.min(left, 2147483647));
    };
    timer = setTimeout(check, Math.min(remaining, 2147483647));
    return () => clearTimeout(timer);
  }, [deadline]);

  const open = canRespond && !expired;
  const shown = options.filter(
    (option) =>
      waitingOptionIds.includes(option.id) ||
      (open && option.full && !option.confirmed),
  );
  if (!participantId) {
    return open && shown.length > 0 ? (
      <p className="text-muted-foreground text-sm">
        <Trans
          i18nKey="waitlistCreateResponse"
          defaults="To join a waitlist, first save a response with your name. Choose No for a full option."
        />
      </p>
    ) : null;
  }
  if (!shown.length && !error) return null;

  return (
    <section
      className="space-y-2 rounded-md border p-3 text-sm"
      aria-label={t("waitlistTitle", { defaultValue: "Waitlist" })}
    >
      <h3 className="font-medium">
        <Trans i18nKey="waitlistTitle" defaults="Waitlist" />
      </h3>
      {shown.map((option) => {
        const waiting = waitingOptionIds.includes(option.id);
        return (
          <div
            key={option.id}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              {option.label}
              {waiting ? (
                <>
                  {" "}
                  —{" "}
                  <strong>
                    <Trans i18nKey="waitlistWaiting" defaults="Waiting" />
                  </strong>
                </>
              ) : null}
            </span>
            {open ? (
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={pending}
                onClick={async () => {
                  setPending(true);
                  setError(null);
                  const result = await runBallotAction(() =>
                    changeWaitlistAction({
                      participantId,
                      optionId: option.id,
                      token,
                      join: !waiting,
                    }),
                  );
                  setPending(false);
                  if (!result.ok) setError(errorMessage(result.reason));
                  router.refresh();
                }}
              >
                {waiting ? (
                  <Trans i18nKey="waitlistLeave" defaults="Leave waitlist" />
                ) : (
                  <Trans i18nKey="waitlistJoin" defaults="Join waitlist" />
                )}
              </Button>
            ) : null}
          </div>
        );
      })}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
