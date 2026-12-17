"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { passwordManagerIgnoreProps } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@rallly/ui/form";
import { Input } from "@rallly/ui/input";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@rallly/ui/segmented-control";
import { useRouter } from "next/navigation";
import React from "react";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { OnboardingActions } from "@/components/onboarding-shell";
import { TimeZoneSelect } from "@/components/time-zone-picker/time-zone-select";
import { Trans, useTranslation } from "@/i18n/client";
import { authClient } from "@/lib/auth-client";
import { getLocaleDefaults } from "@/lib/datetime/locales";
import type { TimeFormat } from "@/lib/datetime/types";
import { useLocale } from "@/lib/locale/client";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";

const profileFormSchema = z.object({
  name: z.string().trim().min(1).max(100),
  timeZone: z.string().min(1),
  timeFormat: z.enum(["hours12", "hours24"]),
});

export function ProfileForm({
  defaultName,
  defaultTimeZone,
  defaultTimeFormat,
  nextHref,
}: {
  defaultName: string;
  defaultTimeZone?: string;
  defaultTimeFormat?: TimeFormat;
  nextHref: string;
}) {
  const { t } = useTranslation();
  const { locale } = useLocale();
  const router = useRouter();
  const [isNavigating, startTransition] = React.useTransition();

  const form = useForm({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      name: defaultName,
      timeZone: defaultTimeZone || getBrowserTimeZone(),
      timeFormat: defaultTimeFormat ?? getLocaleDefaults(locale).timeFormat,
    },
  });

  const isBusy = form.formState.isSubmitting || isNavigating;

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(async ({ name, timeZone, timeFormat }) => {
          const res = await authClient.updateUser({
            name,
            timeZone,
            timeFormat,
            locale,
          });

          if (res.error) {
            form.setError("root", { message: res.error.message });
            return;
          }

          // The client router cache (staleTimes.dynamic) still holds this
          // step as first rendered, empty. Purge it so Back from the next
          // step shows what was just saved.
          startTransition(() => {
            router.refresh();
            router.push(nextHref);
          });
        })}
        className="space-y-4"
      >
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Trans i18nKey="name" defaults="Name" />
              </FormLabel>
              <FormControl>
                <Input
                  {...field}
                  autoComplete="name"
                  {...passwordManagerIgnoreProps}
                  placeholder={t("namePlaceholder", {
                    defaultValue: "Jessie Smith",
                  })}
                  disabled={isBusy}
                  autoFocus={true}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="timeZone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Trans i18nKey="timeZone" defaults="Time zone" />
              </FormLabel>
              <FormControl>
                <TimeZoneSelect
                  className="min-w-0"
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={isBusy}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="timeFormat"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Trans i18nKey="timeFormat" defaults="Time format" />
              </FormLabel>
              <FormControl>
                <SegmentedControl
                  className="w-full"
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={isBusy}
                >
                  <SegmentedControlItem
                    value="hours12"
                    className="flex-1 px-3 text-sm"
                  >
                    <Trans i18nKey="12h" defaults="12-hour" />
                  </SegmentedControlItem>
                  <SegmentedControlItem
                    value="hours24"
                    className="flex-1 px-3 text-sm"
                  >
                    <Trans i18nKey="24h" defaults="24-hour" />
                  </SegmentedControlItem>
                </SegmentedControl>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {form.formState.errors.root?.message ? (
          <FormMessage>{form.formState.errors.root.message}</FormMessage>
        ) : null}
        <OnboardingActions>
          <Button type="submit" variant="primary" size="lg" loading={isBusy}>
            <Trans i18nKey="continue" defaults="Continue" />
          </Button>
        </OnboardingActions>
      </form>
    </Form>
  );
}
