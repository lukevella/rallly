"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { buttonVariants, passwordManagerIgnoreProps } from "@rallly/ui";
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
import { RadioGroup, RadioGroupItem } from "@rallly/ui/radio-group";
import { useMutation } from "@tanstack/react-query";
import { BriefcaseIcon, UserIcon } from "lucide-react";
import React from "react";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { setupSpaceAction } from "@/app/setup/actions";
import { Link } from "@/components/link";
import { OnboardingActions } from "@/components/onboarding-shell";
import { IndustrySelect } from "@/features/space/components/industry-select";
import { industries } from "@/features/space/constants";
import { inferIndustry } from "@/features/space/utils";
import { JobTitleSelect } from "@/features/user/components/job-title-select";
import { JOB_TITLE_OTHER_MAX_LENGTH } from "@/features/user/constants";
import { Trans, useTranslation } from "@/i18n/client";

function useSetupFormSchema() {
  const { t } = useTranslation();
  return React.useMemo(() => {
    return z
      .object({
        spaceType: z.enum(["personal", "work"]),
        organizationName: z.string().max(100),
        // Both optional: a required field against a guessed taxonomy forces
        // bad matches, and a skipped one reads as "none of these fit", which
        // is itself signal.
        industry: z.enum(industries).nullable(),
        jobTitle: z.string().max(JOB_TITLE_OTHER_MAX_LENGTH).nullable(),
      })
      .refine(
        (data) =>
          data.spaceType === "personal" ||
          data.organizationName.trim().length > 0,
        {
          path: ["organizationName"],
          message: t("setupOrganizationNameMissing", {
            defaultValue: "Enter your organization's name",
          }),
        },
      );
  }, [t]);
}

// Back leaves this page, so the form would unmount and lose an unsubmitted
// draft. It is parked in sessionStorage for the return trip and dropped on
// submit. It is checked for shape only: the form validates on submit, so an
// over-long name still comes back to be corrected.
const draftKey = "setup-space-draft";

const draftSchema = z.object({
  spaceType: z.enum(["personal", "work"]),
  organizationName: z.string(),
  industry: z.enum(industries).nullable(),
  jobTitle: z.string().nullable(),
  // "Prefer not to say" stores null like an unanswered field, so the choice
  // travels separately.
  industryDeclined: z.boolean().default(false),
  jobTitleDeclined: z.boolean().default(false),
  jobTitleOther: z.boolean().default(false),
});

type Draft = z.infer<typeof draftSchema>;

function readDraft() {
  try {
    const raw = sessionStorage.getItem(draftKey);
    if (!raw) {
      return null;
    }
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeDraft(value: Draft | null) {
  try {
    if (value) {
      sessionStorage.setItem(draftKey, JSON.stringify(value));
    } else {
      sessionStorage.removeItem(draftKey);
    }
  } catch {}
}

function SpaceTypeOption({
  value,
  icon,
  label,
}: {
  value: string;
  icon: React.ReactNode;
  label: string;
}) {
  const id = React.useId();
  return (
    <label
      htmlFor={id}
      className="group flex h-10 cursor-pointer items-center gap-2 rounded-control border border-input bg-card px-3 text-sm transition-colors hover:bg-accent has-data-checked:border-primary has-data-checked:bg-primary/5"
    >
      <span className="text-muted-foreground group-has-data-checked:text-primary">
        {icon}
      </span>
      <span className="flex-1 font-normal">{label}</span>
      <RadioGroupItem className="hidden" id={id} value={value} />
    </label>
  );
}

export function SpaceForm({
  email,
  backHref,
}: {
  backHref: string;
  /**
   * Only used to guess an industry. The server runs the same classifier on
   * the way in, so nothing here is trusted — this just lets the guess follow
   * the organization name as it is typed, which the server can't see yet.
   */
  email: string;
}) {
  const { t } = useTranslation();
  const schema = useSetupFormSchema();
  const setupSpace = useMutation(mutationOptions(setupSpaceAction));

  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      spaceType: "personal" as const,
      organizationName: "",
      industry: inferIndustry({ email, organizationName: "" }) ?? null,
      jobTitle: null,
    },
  });

  const spaceType = form.watch("spaceType");

  // The inferred value is a prefill, not an answer: once the user touches the
  // field it stops moving, and what gets stored is whatever they confirmed.
  const industryTouched = React.useRef(false);
  const declined = React.useRef({ industry: false, jobTitle: false });
  const jobTitleOther = React.useRef(false);

  // The selects keep some state of their own (the opt-out, a custom role),
  // so a restored draft remounts them to start from it.
  const [restored, setRestored] = React.useState<Draft | null>(null);

  React.useEffect(() => {
    const draft = readDraft();
    if (draft) {
      const {
        industryDeclined,
        jobTitleDeclined,
        jobTitleOther: other,
        ...values
      } = draft;
      jobTitleOther.current = other;
      industryTouched.current = true;
      declined.current = {
        industry: industryDeclined,
        jobTitle: jobTitleDeclined,
      };
      form.reset(values);
      setRestored(draft);
    }
  }, [form]);

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(
          async ({ spaceType, organizationName, industry, jobTitle }) => {
            // Server errors surface through the global mutation toast; the
            // button unlocks (isSuccess stays false) so the user can retry.
            // On success the action refreshes the page, which redirects
            // onward while the button stays loading.
            writeDraft(null);
            try {
              await setupSpace.mutateAsync(
                spaceType === "work"
                  ? {
                      spaceType,
                      organizationName: organizationName.trim(),
                      industry: industry ?? undefined,
                      jobTitle: jobTitle ?? undefined,
                    }
                  : { spaceType },
              );
            } catch {}
          },
        )}
        className="space-y-4"
      >
        <FormField
          control={form.control}
          name="spaceType"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Trans i18nKey="setupSpaceAudience" defaults="Who is it for?" />
              </FormLabel>
              <FormControl>
                <RadioGroup
                  value={field.value}
                  onValueChange={(value) => {
                    field.onChange(value);
                    form.clearErrors("organizationName");
                  }}
                  className="grid grid-cols-2 gap-2"
                >
                  <SpaceTypeOption
                    value="personal"
                    icon={<UserIcon className="size-4" />}
                    label={t("spaceTypePersonal", {
                      defaultValue: "Personal",
                    })}
                  />
                  <SpaceTypeOption
                    value="work"
                    icon={<BriefcaseIcon className="size-4" />}
                    label={t("spaceTypeWork", { defaultValue: "Work" })}
                  />
                </RadioGroup>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {spaceType === "work" ? (
          <>
            <FormField
              control={form.control}
              name="organizationName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    <Trans
                      i18nKey="organizationName"
                      defaults="Organization name"
                    />
                  </FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      {...passwordManagerIgnoreProps}
                      onChange={(event) => {
                        field.onChange(event);
                        if (!industryTouched.current) {
                          form.setValue(
                            "industry",
                            inferIndustry({
                              email,
                              organizationName: event.target.value,
                            }) ?? null,
                          );
                        }
                      }}
                      autoFocus={true}
                      placeholder={t("organizationNamePlaceholder", {
                        defaultValue: "e.g. Acme Corp",
                      })}
                      disabled={form.formState.isSubmitting}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {/* Industry first: confirming a sector primes a more precise
                answer to the role question below. */}
            <FormField
              control={form.control}
              name="industry"
              render={({ field }) => (
                <FormItem>
                  <FormLabel htmlFor="industry">
                    <Trans i18nKey="industry" defaults="Industry" />
                    <span className="ml-1 font-normal text-muted-foreground">
                      <Trans i18nKey="optional" defaults="(optional)" />
                    </span>
                  </FormLabel>
                  <FormControl>
                    <IndustrySelect
                      key={restored ? "restored" : "initial"}
                      id="industry"
                      value={field.value}
                      defaultDeclined={restored?.industryDeclined}
                      onValueChange={(value) => {
                        industryTouched.current = true;
                        declined.current.industry = value === null;
                        field.onChange(value);
                      }}
                      disabled={form.formState.isSubmitting}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="jobTitle"
              render={({ field }) => (
                <FormItem>
                  <FormLabel htmlFor="jobTitle">
                    <Trans i18nKey="jobTitle" defaults="Your role" />
                    <span className="ml-1 font-normal text-muted-foreground">
                      <Trans i18nKey="optional" defaults="(optional)" />
                    </span>
                  </FormLabel>
                  <FormControl>
                    <JobTitleSelect
                      key={restored ? "restored" : "initial"}
                      id="jobTitle"
                      value={field.value}
                      defaultDeclined={restored?.jobTitleDeclined}
                      defaultOther={restored?.jobTitleOther}
                      onOtherChange={(isOther) => {
                        jobTitleOther.current = isOther;
                      }}
                      onValueChange={(value) => {
                        declined.current.jobTitle = value === null;
                        field.onChange(value);
                      }}
                      disabled={form.formState.isSubmitting}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        ) : null}
        {form.formState.errors.root?.message ? (
          <FormMessage>{form.formState.errors.root.message}</FormMessage>
        ) : null}
        <OnboardingActions>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={form.formState.isSubmitting || setupSpace.isSuccess}
          >
            <Trans i18nKey="getStarted" defaults="Get started" />
          </Button>
          <Link
            href={backHref}
            onClick={() =>
              writeDraft({
                ...form.getValues(),
                industryDeclined: declined.current.industry,
                jobTitleDeclined: declined.current.jobTitle,
                jobTitleOther: jobTitleOther.current,
              })
            }
            className={buttonVariants({ variant: "ghost", size: "lg" })}
          >
            <Trans i18nKey="back" defaults="Back" />
          </Link>
        </OnboardingActions>
      </form>
    </Form>
  );
}
