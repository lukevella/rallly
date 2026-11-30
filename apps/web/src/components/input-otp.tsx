"use client";

import {
  InputOTP as InputOTPBase,
  InputOTPGroup,
  InputOTPSlot,
  REGEXP_ONLY_DIGITS,
} from "@rallly/ui/input-otp";
import type * as React from "react";
import { useTranslation } from "@/i18n/client";

type InputOTPProps = Omit<
  React.ComponentProps<typeof InputOTPBase>,
  "maxLength" | "pattern" | "children" | "render" | "onComplete"
> & {
  onValidCode?: (code: string) => void;
  fullWidth?: boolean;
};

function InputOTP({ onValidCode, fullWidth, ...props }: InputOTPProps) {
  const { t } = useTranslation();
  return (
    <InputOTPBase
      maxLength={6}
      inputMode="numeric"
      pattern={REGEXP_ONLY_DIGITS}
      aria-label={t("verificationCodePlaceholder", {
        defaultValue: "Enter your 6-digit code",
      })}
      onComplete={onValidCode}
      containerClassName={fullWidth ? "w-full" : undefined}
      {...props}
    >
      <InputOTPGroup className={fullWidth ? "flex-1" : undefined}>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <InputOTPSlot
            key={index}
            index={index}
            className={fullWidth ? "w-auto flex-1" : undefined}
          />
        ))}
      </InputOTPGroup>
    </InputOTPBase>
  );
}

export { InputOTP };
