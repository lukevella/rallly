import { posthog } from "@rallly/posthog/client";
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
import { DropdownMenuItem } from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import copy from "copy-to-clipboard";
import { LinkIcon, PencilIcon } from "lucide-react";
import { usePoll } from "@/features/poll/client";
import {
  useDeleteParticipant,
  useEditToken,
} from "@/features/poll/components/use-poll-actions";
import { Trans, useTranslation } from "@/i18n/client";

/**
 * Opens the response's edit link here, so the host can change someone's
 * votes without a private window. The link's token names the response even
 * when the host is signed in.
 */
export const EditResponseMenuItem = ({ editUrl }: { editUrl: string }) => {
  const poll = usePoll();

  return (
    <DropdownMenuItem
      render={<a href={editUrl} />}
      onClick={() => {
        posthog?.capture("poll_page:participant_edit_response_click", {
          poll_id: poll.id,
        });
      }}
    >
      <PencilIcon />
      <Trans i18nKey="editResponse" defaults="Edit response" />
    </DropdownMenuItem>
  );
};

/**
 * The per response edit link, for handing edit access to someone who
 * responded without an email (or lost the confirmation email).
 */
export const CopyEditLinkMenuItem = ({
  editUrl,
  participantName,
}: {
  editUrl: string;
  participantName: string;
}) => {
  const poll = usePoll();
  const { t } = useTranslation();

  const copyEditLink = () => {
    if (!copy(editUrl)) {
      toast.error(
        t("participantEditLinkCopyFailed", {
          defaultValue: "Couldn't copy the edit link. Try again.",
        }),
      );
      return;
    }
    toast(
      t("participantEditLinkCopied", {
        defaultValue: "Edit link for {name} copied",
        name: participantName,
      }),
    );
    posthog?.capture("poll_page:participant_edit_link_copy", {
      poll_id: poll.id,
    });
  };

  return (
    <DropdownMenuItem onClick={copyEditLink}>
      <LinkIcon />
      <Trans i18nKey="copyEditLink" defaults="Copy edit link" />
    </DropdownMenuItem>
  );
};

export const DeleteParticipantModal = ({
  open,
  onOpenChange,
  participantId,
  participantName,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  participantId: string;
  participantName: string;
  onDelete?: () => void;
}) => {
  const { t } = useTranslation();
  const deleteParticipant = useDeleteParticipant();
  const token = useEditToken();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans
              i18nKey="deleteParticipant"
              defaults="Delete {name}?"
              values={{ name: participantName }}
            />
          </AlertDialogTitle>
          <AlertDialogDescription>
            <Trans
              i18nKey="deleteParticipantDescription"
              defaults="Are you sure you want to delete this participant? This action cannot be undone."
            />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button />}>
            <Trans i18nKey="cancel" />
          </AlertDialogClose>
          <AlertDialogClose
            render={<Button variant="destructive" />}
            disabled={deleteParticipant.isPending}
            onClick={() => {
              const deleted = deleteParticipant
                .execute({ participantId, token })
                .then((result) => {
                  if (!result.ok) {
                    throw new Error(result.reason);
                  }
                  onDelete?.();
                });
              toast.promise(deleted, {
                loading: <Trans i18nKey="loading" defaults="Loading..." />,
                success: t("responseDeleted", {
                  defaultValue: "Response deleted",
                }),
                error: (error: unknown) =>
                  error instanceof Error && error.message === "closed"
                    ? t("pollClosedDescription", {
                        defaultValue: "No more responses are being accepted.",
                      })
                    : t("actionErrorInternalServerError", {
                        defaultValue: "An internal server error occurred",
                      }),
              });
            }}
          >
            <Trans i18nKey="delete" />
          </AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
