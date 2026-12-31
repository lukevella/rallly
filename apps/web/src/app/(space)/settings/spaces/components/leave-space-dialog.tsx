"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { passwordManagerIgnoreProps } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPending,
  DialogTitle,
} from "@rallly/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@rallly/ui/form";
import { Input } from "@rallly/ui/input";
import React from "react";
import { useForm } from "react-hook-form";
import * as z from "zod";

import { Trans, useTranslation } from "@/i18n/client";

interface LeaveSpaceDialogProps extends DialogProps {
  shared: boolean;
  spaceName: string;
  onConfirm: () => Promise<void> | void;
}

export function LeaveSpaceDialog({
  shared,
  spaceName,
  onConfirm,
  children,
  ...rest
}: LeaveSpaceDialogProps) {
  const { t } = useTranslation();

  const formSchema = React.useMemo(
    () =>
      z.object({
        spaceName: z
          .string()
          .transform((s) => s.trim())
          .refine((val) => val === spaceName, {
            error: t("spaceNameMismatch", {
              defaultValue: "Space name does not match",
            }),
          }),
      }),
    [spaceName, t],
  );

  const form = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { spaceName: "" },
  });

  return (
    <Form {...form}>
      <Dialog {...rest}>
        {children}
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="leaveSpace" defaults="Leave space" />
            </DialogTitle>
            <DialogDescription>
              {shared ? (
                <Trans
                  i18nKey="leaveSpaceDescriptionShared"
                  defaults="Remove yourself from this space. Your upcoming events will be canceled and their attendees notified. Everything else you created will stay, including contacts and groups."
                />
              ) : (
                <Trans
                  i18nKey="leaveSpaceDescription"
                  defaults="Remove yourself from this space. Your upcoming events will be canceled and their attendees notified. Your polls will stay for an admin to assign to someone else. Your contacts and groups will be deleted."
                />
              )}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit(async () => {
              try {
                await onConfirm();
              } catch {
                // The caller reports the error; keep what was typed.
                return;
              }
              form.reset();
            })}
          >
            <FormField
              control={form.control}
              name="spaceName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    <Trans
                      i18nKey="confirmSpaceName"
                      defaults="Please type the space name to confirm:"
                    />
                  </FormLabel>
                  <FormControl>
                    <Input
                      autoComplete="off"
                      {...passwordManagerIgnoreProps}
                      placeholder={spaceName}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogPending when={form.formState.isSubmitting} />
            <DialogFooter>
              <DialogClose render={<Button />}>
                <Trans i18nKey="cancel" defaults="Cancel" />
              </DialogClose>
              <Button
                type="submit"
                loading={form.formState.isSubmitting}
                variant="destructive"
              >
                <Trans i18nKey="leaveSpace" defaults="Leave space" />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Form>
  );
}
