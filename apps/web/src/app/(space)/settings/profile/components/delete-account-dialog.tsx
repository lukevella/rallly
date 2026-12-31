"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@rallly/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPending,
  DialogTitle,
  DialogTrigger,
  useDialog,
} from "@rallly/ui/dialog";
import { Field, FieldError, FieldLabel } from "@rallly/ui/field";
import { toast } from "@rallly/ui/sonner";
import React from "react";
import { Controller, useForm } from "react-hook-form";
import { InputOTP } from "@/components/input-otp";
import { accountDeletionCodeSchema } from "@/features/user/account-deletion/schema";
import { useAuthedUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";
import { signOut } from "@/lib/auth-client";
import { useSafeAction } from "@/lib/safe-action/client";
import { useCooldown } from "@/lib/use-cooldown";
import { deleteAccountAction, sendAccountDeletionCodeAction } from "../actions";

const RESEND_COOLDOWN_SECONDS = 30;

/** Resolves to true once the email is on its way; reports a failure itself. */
function useSendCode() {
  const { t } = useTranslation();
  const sendCode = useSafeAction(sendAccountDeletionCodeAction);

  return {
    isPending: sendCode.isPending,
    send: async () => {
      try {
        const { ok } = await sendCode.executeOrThrow();
        if (!ok) {
          toast.error(
            t("sendCodeError", {
              defaultValue: "We couldn't send the code. Please try again.",
            }),
          );
        }
        return ok;
      } catch {
        // useSafeAction reports the error.
        return false;
      }
    },
  };
}

function ReviewDeletionStep({
  summary,
  onCodeSent,
}: {
  summary?: React.ReactNode;
  onCodeSent: () => void;
}) {
  const user = useAuthedUser();
  const sendCode = useSendCode();

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <Trans i18nKey="deleteAccountDialogTitle" defaults="Delete account" />
        </DialogTitle>
        <DialogDescription>
          <Trans
            i18nKey="deleteAccountDialogDescription"
            defaults="Are you sure you want to delete your account?"
          />
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3 text-sm">
        <p>
          <Trans
            i18nKey="deleteAccountDialogDataWarning"
            defaults="Your account, your spaces and everything in them will be permanently deleted."
          />
        </p>
        {summary}
        <p>
          <Trans
            i18nKey="deleteAccountSendCodeInstruction"
            defaults="To confirm, we'll send a verification code to {email}."
            values={{ email: user.email }}
          />
        </p>
      </div>
      <DialogPending when={sendCode.isPending} />
      <DialogFooter>
        <DialogClose render={<Button />}>
          <Trans i18nKey="cancel" defaults="Cancel" />
        </DialogClose>
        <Button
          variant="primary"
          loading={sendCode.isPending}
          // `loading` only blocks the pointer, not a repeated Enter key.
          disabled={sendCode.isPending}
          onClick={async () => {
            if (await sendCode.send()) {
              onCodeSent();
            }
          }}
        >
          <Trans i18nKey="deleteAccountSendCode" defaults="Send code" />
        </Button>
      </DialogFooter>
    </>
  );
}

function ConfirmDeletionStep({ onBack }: { onBack: () => void }) {
  const user = useAuthedUser();
  const { t } = useTranslation();
  const codeId = React.useId();
  const resendCooldown = useCooldown(RESEND_COOLDOWN_SECONDS);
  const sendCode = useSendCode();
  const deleteAccount = useSafeAction(deleteAccountAction);
  const form = useForm({
    defaultValues: { code: "" },
    resolver: zodResolver(accountDeletionCodeSchema, {
      error: () =>
        t("verificationCodePlaceholder", {
          defaultValue: "Enter your 6-digit code",
        }),
    }),
  });

  const resend = async () => {
    if (!(await sendCode.send())) {
      return;
    }
    form.reset();
    resendCooldown.restart();
    toast.success(
      t("newCodeSent", { defaultValue: "We've sent you a new code" }),
    );
  };

  return (
    <form
      onSubmit={form.handleSubmit(async ({ code }) => {
        // Handled at the call site, not in hook callbacks: leaving the
        // page must happen even if this dialog unmounts first, and
        // hook callbacks do not run after unmount.
        let result: Awaited<ReturnType<typeof deleteAccount.executeOrThrow>>;
        try {
          result = await deleteAccount.executeOrThrow({ code });
        } catch {
          // useSafeAction reports the error.
          return;
        }

        if (!result.ok) {
          const messages = {
            invalid: t("wrongVerificationCode", {
              defaultValue: "Your verification code is incorrect",
            }),
            expired: t("expiredVerificationCode", {
              defaultValue:
                "This code has expired. Request a new one to continue.",
            }),
            tooManyAttempts: t("tooManyVerificationAttempts", {
              defaultValue:
                "Too many incorrect attempts. Request a new code to continue.",
            }),
          };
          form.setError("code", { message: messages[result.reason] });
          return;
        }

        // The server already revoked the session; sign out clears the
        // cookies before leaving the page.
        signOut()
          .catch(() => {})
          .finally(() => {
            window.location.href = "/";
          });
      })}
    >
      <DialogHeader>
        <DialogTitle>
          <Trans i18nKey="deleteAccountDialogTitle" defaults="Delete account" />
        </DialogTitle>
        <DialogDescription>
          <Trans
            i18nKey="emailChangeVerifyDescription"
            defaults="Enter the 6 digit verification code we sent to {email}."
            values={{ email: user.email }}
          />
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <Controller
          control={form.control}
          name="code"
          render={({ field, fieldState }) => (
            <Field className="gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <FieldLabel htmlFor={codeId}>
                  <Trans
                    i18nKey="verificationCodeLabel"
                    defaults="Verification code"
                  />
                </FieldLabel>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto px-0 text-foreground"
                  disabled={
                    deleteAccount.isPending ||
                    sendCode.isPending ||
                    resendCooldown.secondsLeft > 0
                  }
                  onClick={resend}
                >
                  {resendCooldown.secondsLeft > 0 ? (
                    <Trans
                      i18nKey="resendCodeIn"
                      defaults="Resend in {seconds}s"
                      values={{ seconds: resendCooldown.secondsLeft }}
                    />
                  ) : (
                    <Trans i18nKey="resendCode" defaults="Resend" />
                  )}
                </Button>
              </div>
              {/* A complete code never submits by itself: deletion cannot be
                  undone, so it always takes a click on the button. */}
              <InputOTP
                id={codeId}
                aria-label={t("verificationCodeLabel", {
                  defaultValue: "Verification code",
                })}
                fullWidth
                {...field}
                onChange={(value) => {
                  form.clearErrors("code");
                  field.onChange(value);
                }}
                disabled={deleteAccount.isPending}
                autoFocus={true}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <p className="text-sm">
          <Trans
            i18nKey="deleteAccountDialogImmediateWarning"
            defaults="Your account and data will be deleted immediately. This cannot be undone."
          />
        </p>
      </div>
      <DialogPending when={deleteAccount.isPending || sendCode.isPending} />
      <DialogFooter>
        <Button
          type="button"
          disabled={deleteAccount.isPending || sendCode.isPending}
          onClick={onBack}
        >
          <Trans i18nKey="back" defaults="Back" />
        </Button>
        <Button
          type="submit"
          variant="destructive"
          loading={deleteAccount.isPending}
          disabled={deleteAccount.isPending || sendCode.isPending}
        >
          <Trans i18nKey="deleteAccount" defaults="Delete account" />
        </Button>
      </DialogFooter>
    </form>
  );
}

export function DeleteAccountDialog({
  trigger,
  summary,
}: {
  /** Rendered as the dialog trigger; the caller styles it and wires aria labels. */
  trigger: React.ReactElement;
  summary?: React.ReactNode;
}) {
  const dialog = useDialog();
  const [isCodeSent, setIsCodeSent] = React.useState(false);

  return (
    <Dialog
      {...dialog.dialogProps}
      onOpenChange={(open) => {
        dialog.dialogProps.onOpenChange(open);
        if (!open) {
          setIsCodeSent(false);
        }
      }}
    >
      <DialogTrigger render={trigger} />
      <DialogContent>
        {isCodeSent ? (
          <ConfirmDeletionStep onBack={() => setIsCodeSent(false)} />
        ) : (
          <ReviewDeletionStep
            summary={summary}
            onCodeSent={() => setIsCodeSent(true)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
