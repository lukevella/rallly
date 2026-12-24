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
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { submitRsvpAction } from "@/features/scheduled-event/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

const formSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email(),
});

export function RegistrationForm({
  eventId,
  onSuccess,
}: {
  eventId: string;
  onSuccess: (registration: { name: string; email: string }) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const form = useForm({
    defaultValues: {
      name: "",
      email: "",
    },
    resolver: zodResolver(formSchema),
  });
  const submitRsvp = useSafeAction(submitRsvpAction);

  // Handled at the call site, not in a hook callback: the action's response
  // can render a page without this form (the last seat taken), and
  // useAction's callbacks do not run after an unmount.
  const handleSubmit = async (input: { name: string; email: string }) => {
    const data = await submitRsvp
      .executeOrThrow({ eventId, ...input, status: "accepted" })
      // useSafeAction reports the error
      .catch(() => null);
    if (!data) {
      return;
    }
    if (!data.ok && data.reason === "already_responded") {
      form.setError("email", {
        message: t("eventRegisterAlreadyResponded", {
          defaultValue: "This email has already been used to respond",
        }),
      });
      return;
    }

    // The page rendered with the action's response predates the guest
    // session the action created, so it doesn't know this visitor yet. On
    // a refusal, the refreshed page shows why in place of this form.
    router.refresh();

    if (data.ok) {
      onSuccess(input);
    }
  };

  return (
    <Form {...form}>
      <form
        className="grid gap-4"
        onSubmit={form.handleSubmit((data) => {
          handleSubmit({ name: data.name, email: data.email });
        })}
      >
        <FormField
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Trans i18nKey="name" defaults="Name" />
              </FormLabel>
              <FormControl>
                <Input
                  autoFocus
                  autoComplete="name"
                  disabled={submitRsvp.isPending}
                  placeholder={t("namePlaceholder", {
                    defaultValue: "Jessie Smith",
                  })}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Trans i18nKey="email" defaults="Email" />
              </FormLabel>
              <FormControl>
                <Input
                  type="email"
                  autoComplete="email"
                  disabled={submitRsvp.isPending}
                  placeholder={t("emailPlaceholder", {
                    defaultValue: "jessie.smith@example.com",
                  })}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <DialogPending when={submitRsvp.isPending} />
        <Button
          size="lg"
          variant="primary"
          type="submit"
          loading={submitRsvp.isPending}
        >
          <Trans i18nKey="register" defaults="Register" />
        </Button>
      </form>
    </Form>
  );
}
