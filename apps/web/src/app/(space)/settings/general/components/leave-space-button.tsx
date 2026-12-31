"use client";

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
  DialogTrigger,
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
import { toast } from "@rallly/ui/sonner";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { leaveActiveSpaceAction } from "@/features/space/actions";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

interface LeaveSpaceDialogProps extends DialogProps {
  shared: boolean;
  spaceName: string;
  spaceId: string;
}

const formName = "leave-space-form";

function LeaveSpaceDialog({
  shared,
  spaceName,
  spaceId,
  children,
  ...rest
}: LeaveSpaceDialogProps) {
  const form = useForm<{ spaceName: string }>({
    defaultValues: {
      spaceName: "",
    },
  });

  const leaveSpace = useSafeAction(leaveActiveSpaceAction);

  const router = useRouter();
  const { t } = useTranslation();

  return (
    <Form {...form}>
      <Dialog {...rest}>
        {children}

        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <Trans i18nKey="leaveSpaceDialogTitle" defaults="Leave space" />
            </DialogTitle>
            <DialogDescription>
              {shared ? (
                <Trans
                  i18nKey="leaveSpaceDialogDescriptionShared"
                  defaults="Are you sure you want to leave this space? Your upcoming events will be canceled and their attendees notified. Everything else you created will stay, including contacts and groups."
                />
              ) : (
                <Trans
                  i18nKey="leaveSpaceDialogDescription"
                  defaults="Are you sure you want to leave this space? Your upcoming events will be canceled and their attendees notified. Your polls will stay for an admin to assign to someone else. Your contacts and groups will be deleted."
                />
              )}
            </DialogDescription>
          </DialogHeader>
          <form
            id={formName}
            onSubmit={form.handleSubmit(async () => {
              // Handled at the call site, not in hook callbacks: the page
              // refresh can unmount this dialog once another space is
              // active, and hook callbacks do not run after unmount.
              try {
                await leaveSpace.executeOrThrow();
              } catch {
                // useSafeAction reports the error.
                return;
              }
              toast.success(
                t("leftSpaceSuccess", {
                  defaultValue: "You have left the space",
                }),
              );
              router.push("/");
            })}
          >
            <FormField
              control={form.control}
              name="spaceName"
              rules={{
                validate: (value) => {
                  if (value !== spaceName) {
                    return t("spaceNameMismatch", {
                      defaultValue: "Space name does not match",
                    });
                  }
                  return true;
                },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    <Trans
                      i18nKey="leaveSpaceInstruction"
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
          </form>
          <DialogPending when={leaveSpace.isPending} />
          <DialogFooter>
            <DialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </DialogClose>
            <Button
              form={formName}
              type="submit"
              loading={leaveSpace.isPending}
              variant="destructive"
            >
              <Trans i18nKey="leaveSpace" defaults="Leave space" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Form>
  );
}

interface LeaveSpaceButtonProps {
  shared: boolean;
  spaceName: string;
  spaceId: string;
}

export function LeaveSpaceButton({
  shared,
  spaceName,
  spaceId,
}: LeaveSpaceButtonProps) {
  return (
    <LeaveSpaceDialog shared={shared} spaceName={spaceName} spaceId={spaceId}>
      <DialogTrigger render={<Button className="text-destructive" />}>
        <Trans i18nKey="leaveSpace" defaults="Leave space" />
      </DialogTrigger>
    </LeaveSpaceDialog>
  );
}
