"use client";

import { posthog } from "@rallly/posthog/client";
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
 * For a voter who lost their edit link: a link in the ballot's header that
 * opens a sheet where they ask for it again by email.
 */
export function RequestEditLink({ pollId }: { pollId: string }) {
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
      <Button
        variant="link"
        size="sm"
        className="h-auto shrink-0 px-0 text-muted-foreground hover:text-foreground"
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
        <Trans i18nKey="alreadyVoted" defaults="Already voted?" />
      </Button>
      <Sheet {...dialog.dialogProps}>
        <SheetContent className="flex flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b px-6 py-4">
            <SheetTitle className="text-base">
              <Trans i18nKey="alreadyVoted" defaults="Already voted?" />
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
                  <Trans i18nKey="checkYourEmail" defaults="Check your email" />
                </p>
                <p className="text-muted-foreground text-sm">
                  <Trans
                    i18nKey="requestEditLinkSent"
                    defaults="If {email} has a response on this poll, we've sent it a link to change it."
                    values={{ email: sentTo }}
                  />
                </p>
                <Button className="mt-2" onClick={() => dialog.dismiss()}>
                  <Trans i18nKey="done" defaults="Done" />
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                {/* Still the sheet's description for screen readers, in the
                    body so it reads as part of the form. */}
                <SheetDescription className="text-sm">
                  <Trans
                    i18nKey="requestEditLinkDescription"
                    defaults="Enter the email address you voted with and we'll send you a link to change your response."
                  />
                </SheetDescription>
                <Field>
                  <FieldLabel htmlFor="request-edit-link-email">
                    <Trans i18nKey="email" defaults="Email" />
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
                  <Trans i18nKey="sendLink" defaults="Send link" />
                </Button>
              </form>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
