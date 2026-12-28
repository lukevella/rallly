"use client";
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
import { useRouter } from "next/navigation";
import { duplicatePollAction } from "@/features/poll/actions";
import { DuplicateForm } from "@/features/poll/components/duplicate-form";
import { showOpenPollLimit } from "@/features/poll/limit/client";
import { Trans } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

const formName = "duplicate-form";
export function DuplicateDialog({
  pollId,
  pollTitle,
  ...props
}: DialogProps & { pollId: string; pollTitle: string }) {
  const duplicate = useSafeAction(duplicatePollAction, {
    invalidates: ["search"],
  });
  const router = useRouter();
  return (
    <Dialog {...props}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans i18nKey="duplicate" />
          </DialogTitle>
          <DialogDescription>
            <Trans
              i18nKey="duplicateDescription"
              defaults="Create a new poll based on this one"
            />
          </DialogDescription>
        </DialogHeader>
        <DuplicateForm
          name={formName}
          defaultValues={{
            title: pollTitle,
          }}
          onSubmit={(data) => {
            duplicate.executeOrThrow({ pollId, newTitle: data.title }).then(
              (res) => {
                if (!res) {
                  return;
                }
                if (res.ok) {
                  router.push(`/polls/${res.data.id}`);
                  return;
                }
                props.onOpenChange?.(false);
                showOpenPollLimit("duplicate", res.error.usage);
              },
              // useSafeAction reports the error
              () => {},
            );
          }}
        />
        <DialogPending when={duplicate.isPending} />
        <DialogFooter>
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" />
          </DialogClose>
          <Button
            type="submit"
            loading={duplicate.isPending}
            variant="primary"
            form={formName}
          >
            <Trans i18nKey="duplicate" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
