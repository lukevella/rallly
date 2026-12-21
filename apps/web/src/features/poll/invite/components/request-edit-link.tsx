"use client";

import { posthog } from "@rallly/posthog/client";
import { cn } from "@rallly/ui";
import { Alert, AlertDescription } from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { Field, FieldLabel } from "@rallly/ui/field";
import { Input } from "@rallly/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@rallly/ui/sheet";
import { MailCheckIcon } from "lucide-react";
import * as React from "react";
import {
  runBallotAction,
  useBallotErrorMessage,
} from "@/features/poll/invite/client";
import { requestResponseEditLinksAction } from "@/features/poll/participant/actions";
import { Trans } from "@/i18n/client";

/**
 * For a voter who lost their edit link: a line by the ballot's submit button,
 * before a response, that opens a sheet where they ask for it again by email.
 */
export function RequestEditLink({
  pollId,
  className,
}: {
  pollId: string;
  className?: string;
}) {
  const dialog = useDialog();
  const errorMessage = useBallotErrorMessage();
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  // Bumped each time the sheet opens, so a request from an earlier opening
  // that finishes late does not replace the form in this one.
  const openingRef = React.useRef(0);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The sheet renders inside the ballot's form in the React tree, so its
    // submit would otherwise reach the ballot's handler too.
    event.stopPropagation();
    if (pending) return;
    const opening = openingRef.current;
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    setPending(true);
    setError(null);
    const result = await runBallotAction(() =>
      requestResponseEditLinksAction({ pollId, email }),
    );
    if (opening !== openingRef.current) return;
    setPending(false);
    if (result.ok) {
      posthog?.capture("poll_vote:edit_link_request_submit", {
        poll_id: pollId,
      });
      setSentTo(email.trim());
    } else {
      posthog?.capture("poll_vote:edit_link_request_error", {
        poll_id: pollId,
        reason: result.reason,
        ...result.detail,
      });
      setError(errorMessage(result.reason));
    }
  }

  return (
    <>
      {/* Plain muted text: most voters have not voted yet, so it stays out of
          their way. */}
      <p className={cn("text-sm", className)}>
        <button
          type="button"
          className="relative rounded-xs text-muted-foreground underline decoration-muted-foreground/40 underline-offset-2 outline-none hover:text-foreground hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
          {...dialog.triggerProps}
          onClick={() => {
            posthog?.capture("poll_vote:already_voted_click", {
              poll_id: pollId,
            });
            openingRef.current += 1;
            setSentTo(null);
            setError(null);
            setPending(false);
            dialog.trigger();
          }}
        >
          {/* A fingertip's worth of target around the words on a touch screen. */}
          <span
            aria-hidden="true"
            className="-translate-1/2 absolute top-1/2 left-1/2 pointer-fine:hidden size-[max(100%,3rem)]"
          />
          <Trans ns="invite" i18nKey="alreadyVoted" defaults="Already voted?" />
        </button>
      </p>
      <Sheet {...dialog.dialogProps}>
        <SheetContent className="sm:max-w-md">
          <SheetHeader>
            <SheetTitle>
              <Trans
                ns="invite"
                i18nKey="alreadyVoted"
                defaults="Already voted?"
              />
            </SheetTitle>
          </SheetHeader>
          {/* Live, so the confirmation that replaces the form is announced. */}
          <div aria-live="polite" className="p-6">
            {sentTo ? (
              <div className="flex flex-col items-start gap-3">
                <MailCheckIcon
                  aria-hidden="true"
                  className="size-6 text-muted-foreground"
                />
                <p className="font-medium">
                  <Trans
                    ns="invite"
                    i18nKey="checkYourEmail"
                    defaults="Check your email"
                  />
                </p>
                <p className="text-muted-foreground text-sm">
                  <Trans
                    ns="invite"
                    i18nKey="requestEditLinkSent"
                    defaults="If {email} has a response on this poll, we've sent it a link to change it."
                    values={{ email: sentTo }}
                  />
                </p>
                <Button className="mt-2" onClick={() => dialog.dismiss()}>
                  <Trans ns="invite" i18nKey="done" defaults="Done" />
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                {/* Still the sheet's description for screen readers, in the
                    body so it reads as part of the form. */}
                <SheetDescription className="text-sm">
                  <Trans
                    ns="invite"
                    i18nKey="requestEditLinkDescription"
                    defaults="Enter the email address you voted with and we'll send you a link to change your response."
                  />
                </SheetDescription>
                <Field>
                  <FieldLabel htmlFor="request-edit-link-email">
                    <Trans ns="invite" i18nKey="email" defaults="Email" />
                  </FieldLabel>
                  <Input
                    id="request-edit-link-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    autoFocus
                  />
                </Field>
                {error ? (
                  <Alert variant="error">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                ) : null}
                <Button
                  type="submit"
                  variant="primary"
                  loading={pending}
                  disabled={pending}
                  className="self-start"
                >
                  <Trans ns="invite" i18nKey="sendLink" defaults="Send link" />
                </Button>
              </form>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
