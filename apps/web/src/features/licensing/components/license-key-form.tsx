"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@rallly/ui/button";
import { DialogPending } from "@rallly/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@rallly/ui/form";
import { Input } from "@rallly/ui/input";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { validateLicenseKeyAction } from "@/features/licensing/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { isActionFailedError, useSafeAction } from "@/lib/safe-action/client";
import { checkLicenseKey } from "../utils";

const formSchema = z.object({
  licenseKey: z.string().trim().min(1).refine(checkLicenseKey, {
    error: "Invalid license key",
  }),
});

export function LicenseKeyForm({ onSuccess }: { onSuccess?: () => void }) {
  const { t } = useTranslation();
  const form = useForm({
    defaultValues: {
      licenseKey: "",
    },
    resolver: zodResolver(formSchema),
  });

  const validateLicenseKey = useSafeAction(validateLicenseKeyAction);

  // Handled at the call site, not in hook callbacks, so onSuccess runs even
  // if the page's refresh unmounts this form first.
  const handleValidate = async (licenseKey: string) => {
    try {
      await validateLicenseKey.executeOrThrow({ key: licenseKey });
    } catch (error) {
      form.setError("licenseKey", {
        message: isActionFailedError(error)
          ? t("licenseKeyErrorInvalidLicenseKey", {
              defaultValue: "Invalid license key",
            })
          : t("licenseKeyGenericError", {
              defaultValue:
                "An error occurred while validating the license key",
            }),
      });
      return;
    }
    onSuccess?.();
  };

  return (
    <Form {...form}>
      <form
        className="space-y-4"
        onSubmit={form.handleSubmit((data) => {
          handleValidate(data.licenseKey);
        })}
      >
        <FormField
          name="licenseKey"
          render={({ field }) => {
            return (
              <FormItem>
                <FormLabel>
                  <Trans i18nKey="licenseKey" defaults="License key" />
                </FormLabel>
                <FormControl>
                  <Input
                    className="font-mono"
                    disabled={validateLicenseKey.isPending}
                    placeholder="RLYV4-XXXX-XXXX-XXXX-XXXX-XXXX"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            );
          }}
        />

        <DialogPending when={validateLicenseKey.isPending} />
        <div className="flex gap-2">
          <Button
            variant="primary"
            loading={validateLicenseKey.isPending}
            type="submit"
          >
            <Trans i18nKey="activate" defaults="Activate" />
          </Button>
        </div>
      </form>
    </Form>
  );
}
