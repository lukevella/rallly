"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { TurnstileInstance } from "@marsidev/react-turnstile";
import { posthog } from "@rallly/posthog/client";
import { Button } from "@rallly/ui/button";
import { Field, FieldError, FieldLabel } from "@rallly/ui/field";
import { Form } from "@rallly/ui/form";
import { toast } from "@rallly/ui/sonner";
import { InfoIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import React from "react";
import { Controller, useForm } from "react-hook-form";
import * as z from "zod";

import { InputOTP } from "@/components/input-otp";
import { Turnstile } from "@/components/turnstile";
import { Trans, useTranslation } from "@/i18n/client";
import { authClient } from "@/lib/auth-client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import {
  isCaptchaRejection,
  reportCaptchaBlocked,
} from "@/lib/turnstile-report";
import { useCooldown } from "@/lib/use-cooldown";
import { validateRedirectUrl } from "@/lib/utils/redirect";

const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

const RESEND_COOLDOWN_SECONDS = 30;

const otpFormSchema = z.object({
  otp: z.string().length(6),
});

export function OTPForm({
  email,
  mode,
}: {
  email: string;
  /**
   * "sign-in" verifies with signIn.emailOtp, which creates an account when
   * the email is new. "email-verification" only signs into existing
   * accounts — used when registration is disabled.
   */
  mode: "sign-in" | "email-verification";
}) {
  const { t, i18n } = useTranslation();
  const isCaptchaEnabled = useFeatureFlag("captcha");
  const isTurnstileEnabled = isCaptchaEnabled && !!turnstileSiteKey;
  const turnstileRef = React.useRef<TurnstileInstance>(null);
  const otpId = React.useId();
  const helpId = React.useId();
  const errorId = React.useId();
  const resendCooldown = useCooldown(RESEND_COOLDOWN_SECONDS);
  const [isResending, setIsResending] = React.useState(false);
  const form = useForm({
    defaultValues: {
      otp: "",
    },
    resolver: zodResolver(otpFormSchema),
  });

  const searchParams = useSearchParams();
  const handleSubmit = form.handleSubmit(async (data) => {
    const res =
      mode === "sign-in"
        ? await authClient.signIn.emailOtp({
            email,
            otp: data.otp,
          })
        : await authClient.emailOtp.verifyEmail({
            email,
            otp: data.otp,
          });

    if (res.error) {
      posthog?.capture("login:otp_verify_error", {
        error_code: res.error.code ?? "UNKNOWN",
        status: res.error.status,
      });

      switch (res.error.code) {
        case "INVALID_OTP":
          form.setError("otp", {
            message: t("wrongVerificationCode", {
              defaultValue: "Your verification code is incorrect",
            }),
          });
          return;
        case "OTP_EXPIRED":
          form.setError("otp", {
            message: t("expiredVerificationCode", {
              defaultValue:
                "This code has expired. Request a new one to continue.",
            }),
          });
          return;
        case "TOO_MANY_ATTEMPTS":
          form.setError("otp", {
            message: t("tooManyVerificationAttempts", {
              defaultValue:
                "Too many incorrect attempts. Request a new code to continue.",
            }),
          });
          return;
        default:
          form.setError("otp", {
            message: res.error.message,
          });
          return;
      }
    }

    const redirectTo = validateRedirectUrl(searchParams?.get("redirectTo"));

    // A freshly created account has no name yet; send it through onboarding
    // to pick one up before continuing to its destination.
    if (mode === "sign-in" && !res.data?.user?.name) {
      window.location.href = redirectTo
        ? `/setup?redirectTo=${encodeURIComponent(redirectTo)}`
        : "/setup";
      return;
    }

    window.location.href = redirectTo ?? "/";
  });

  const isBusy =
    form.formState.isSubmitting || form.formState.isSubmitSuccessful;

  const resend = async () => {
    posthog?.capture("login:otp_resend_click");
    setIsResending(true);
    try {
      let captchaToken: string | undefined;
      if (isTurnstileEnabled) {
        try {
          captchaToken =
            await turnstileRef.current?.getResponsePromise(120_000);
        } catch {
          // The ref is empty when the visitor left the page during the wait.
          if (turnstileRef.current) {
            reportCaptchaBlocked({ form: "resend_code", reason: "no_token" });
          }
          toast.error(
            t("captchaFailed", {
              defaultValue: "Verification failed. Please try again.",
            }),
          );
          return;
        }
      }

      // The send reuses the outstanding code, so a resend never invalidates
      // a code the user is about to type from the first email.
      const res = await authClient.emailOtp.sendVerificationOtp({
        email,
        type: mode,
        fetchOptions: captchaToken
          ? { headers: { "x-captcha-response": captchaToken } }
          : undefined,
      });

      if (res.error) {
        if (isTurnstileEnabled && isCaptchaRejection(res.error.code)) {
          reportCaptchaBlocked({
            form: "resend_code",
            reason: "rejected",
            captchaToken,
          });
        }
        toast.error(
          t("resendCodeError", {
            defaultValue: "We couldn't send a new code. Please try again.",
          }),
        );
        return;
      }

      form.clearErrors("otp");
      resendCooldown.restart();
      toast.success(
        t("resendCodeSuccess", {
          defaultValue: "We've sent the code again",
        }),
      );
    } finally {
      setIsResending(false);
      if (isTurnstileEnabled) {
        turnstileRef.current?.reset();
      }
    }
  };

  return (
    <div className="space-y-6">
      <Form {...form}>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <Controller
            control={form.control}
            name="otp"
            render={({ field, fieldState }) => {
              return (
                <Field className="gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor={otpId}>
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
                        isBusy || isResending || resendCooldown.secondsLeft > 0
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
                  <InputOTP
                    id={otpId}
                    aria-label={t("verificationCodeLabel", {
                      defaultValue: "Verification code",
                    })}
                    fullWidth
                    disabled={isBusy}
                    autoFocus={true}
                    onValidCode={() => {
                      handleSubmit();
                    }}
                    aria-invalid={fieldState.invalid}
                    aria-describedby={
                      fieldState.invalid ? `${helpId} ${errorId}` : helpId
                    }
                    {...field}
                  />
                  <FieldError id={errorId} errors={[fieldState.error]} />
                </Field>
              );
            }}
          />
          {isTurnstileEnabled && turnstileSiteKey ? (
            <Turnstile
              ref={turnstileRef}
              siteKey={turnstileSiteKey}
              language={i18n.language}
            />
          ) : null}
          <Button
            className="w-full"
            variant="primary"
            size="xl"
            type="submit"
            loading={isBusy}
          >
            <Trans i18nKey="verifyCode" defaults="Verify code" />
          </Button>
        </form>
      </Form>
      <p
        id={helpId}
        className="flex items-center gap-2.5 rounded-lg bg-muted px-3 py-2.5 text-muted-foreground text-sm"
      >
        <InfoIcon className="size-4 shrink-0" />
        <Trans
          i18nKey="verificationCodeHelp"
          defaults="Didn't get the email? Check your spam/junk."
        />
      </p>
    </div>
  );
}
