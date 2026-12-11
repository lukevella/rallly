"use client";

import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rallly/ui/dialog";
import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@rallly/ui/form";
import { Input } from "@rallly/ui/input";
import * as React from "react";
import { useForm } from "react-hook-form";
import { Link } from "@/components/link";
import { Trans, useTranslation } from "@/i18n/client";
import { useFormValidation } from "@/lib/utils/form-validation";

/**
 * Asks a guest for the email they can log in with to get their poll back,
 * as the last step before the poll is created.
 */
export function RecoveryEmailDialog({
  onSubmit,
  ...props
}: DialogProps & { onSubmit: (recoveryEmail: string) => Promise<void> }) {
  const { t } = useTranslation();
  const { requiredString, validEmail } = useFormValidation();
  const form = useForm<{ recoveryEmail: string }>({
    defaultValues: { recoveryEmail: "" },
  });
  // handleSubmit does not block a second Enter while the first submit is
  // still creating the poll, which would create it twice.
  const submitting = React.useRef(false);
  const [pending, setPending] = React.useState(false);

  return (
    <Dialog {...props}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans
              i18nKey="recoveryEmailDialogTitle"
              defaults="Keep access to your poll"
            />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="recoveryEmailDialogDescription"
              defaults="Guest polls are managed from this browser. If you lose access, log in with this email to get the poll back."
            />
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(async ({ recoveryEmail }) => {
              if (submitting.current) {
                return;
              }
              submitting.current = true;
              setPending(true);
              try {
                await onSubmit(recoveryEmail.trim());
              } finally {
                submitting.current = false;
                setPending(false);
              }
            })}
          >
            <FormField
              control={form.control}
              name="recoveryEmail"
              rules={{
                validate: (value) =>
                  requiredString(
                    t("recoveryEmail", { defaultValue: "Recovery email" }),
                  )(value) ?? validEmail(value.trim()),
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel htmlFor="recoveryEmail">
                    <Trans i18nKey="recoveryEmail" defaults="Recovery email" />
                  </FormLabel>
                  <Input
                    {...field}
                    type="email"
                    id="recoveryEmail"
                    autoComplete="email"
                    autoFocus
                    className="w-full"
                    placeholder="name@example.com"
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter className="mt-6 sm:items-center sm:justify-between">
              <p className="text-muted-foreground text-sm">
                <Trans
                  i18nKey="recoveryEmailDialogLogin"
                  defaults="Have an account? <a>Log in</a>"
                  components={{
                    a: (
                      <Link
                        className="text-link"
                        href={`/login?redirectTo=${encodeURIComponent("/new")}`}
                      />
                    ),
                  }}
                />
              </p>
              <Button
                type="submit"
                variant="primary"
                loading={pending}
                disabled={pending}
              >
                <Trans i18nKey="createPoll" defaults="Create poll" />
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
