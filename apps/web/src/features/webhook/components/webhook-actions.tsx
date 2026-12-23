"use client";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@rallly/ui/alert-dialog";
import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { Switch } from "@rallly/ui/switch";
import { MoreVerticalIcon, SendIcon, Trash2Icon } from "lucide-react";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import {
  deleteWebhookAction,
  sendWebhookTestEventAction,
  setWebhookEnabledAction,
} from "../actions";

export function WebhookActions({
  webhookId,
  webhookUrl,
  enabled,
}: {
  webhookId: string;
  webhookUrl: string;
  enabled: boolean;
}) {
  const { t } = useTranslation();
  const deleteDialog = useDialog();

  const setEnabled = useSafeAction(setWebhookEnabledAction);
  const sendTestEvent = useSafeAction(sendWebhookTestEventAction);
  const deleteWebhook = useSafeAction(deleteWebhookAction);

  const handleDelete = () => {
    toast.promise(deleteWebhook.executeOrThrow({ webhookId }), {
      loading: <Trans i18nKey="loading" defaults="Loading..." />,
      success: <Trans i18nKey="webhookDeleted" defaults="Webhook deleted" />,
    });
  };

  // Handled at the call site, not in hook callbacks: the loading toast outlives this
  // component, so it must settle even if the row unmounts meanwhile.
  const handleSendTestEvent = async () => {
    const id = `webhook-test-${webhookId}`;
    toast.loading(
      t("webhookTestEventSending", { defaultValue: "Sending test event" }),
      { id },
    );
    try {
      const data = await sendTestEvent.executeOrThrow({ webhookId });
      if (data.ok) {
        toast.success(
          t("webhookTestEventDelivered", {
            defaultValue: "Test event delivered",
          }),
          {
            id,
            description: t("webhookTestEventRespondedWith", {
              defaultValue: "Endpoint responded {status}",
              status: data.status,
            }),
          },
        );
      } else {
        toast.error(
          t("webhookTestEventFailed", { defaultValue: "Test event failed" }),
          { id, description: data.error },
        );
      }
    } catch {
      // useSafeAction reports the error
      toast.dismiss(id);
    }
  };

  return (
    <>
      <Switch
        checked={enabled}
        disabled={setEnabled.isPending}
        aria-label={t("enabled", { defaultValue: "Enabled" })}
        onCheckedChange={(checked) => {
          setEnabled.execute({ webhookId, enabled: checked });
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label={t("moreOptions", { defaultValue: "More options" })}
              variant="ghost"
              size="icon"
            />
          }
        >
          <MoreVerticalIcon className="text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            disabled={sendTestEvent.isPending}
            onClick={handleSendTestEvent}
          >
            <SendIcon />
            <Trans i18nKey="webhookSendTestEvent" defaults="Send test event" />
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              deleteDialog.trigger();
            }}
            variant="destructive"
          >
            <Trash2Icon />
            <Trans i18nKey="delete" defaults="Delete" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog {...deleteDialog.dialogProps}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              <Trans i18nKey="deleteWebhook" defaults="Delete webhook" />
            </AlertDialogTitle>
            <AlertDialogDescription>
              <Trans
                i18nKey="deleteWebhookConfirmation"
                defaults="Are you sure you want to delete {url}? Rallly will stop sending events to it immediately."
                values={{ url: webhookUrl }}
              />
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button />}>
              <Trans i18nKey="cancel" defaults="Cancel" />
            </AlertDialogClose>
            <AlertDialogClose
              render={<Button variant="destructive" />}
              disabled={deleteWebhook.isPending}
              onClick={handleDelete}
            >
              <Trans i18nKey="delete" defaults="Delete" />
            </AlertDialogClose>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
