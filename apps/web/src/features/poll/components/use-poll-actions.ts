import { toast } from "@rallly/ui/sonner";
import { useRouter, useSearchParams } from "next/navigation";
import React from "react";
import { updatePollAction } from "@/features/poll/actions";
import {
  addCommentAction,
  deleteCommentAction,
} from "@/features/poll/comment/actions";
import {
  addParticipantAction,
  deleteParticipantAction,
  renameParticipantAction,
  updateParticipantVotesAction,
} from "@/features/poll/participant/actions";
import { useTranslation } from "@/i18n/client";
import type { AppErrorCode } from "@/lib/errors/app-error";
import { useSafeAction } from "@/lib/safe-action/client";
import type { ParticipantForm } from "./types";

export const normalizeVotes = (
  optionIds: string[],
  votes: ParticipantForm["votes"],
) => {
  return optionIds.map((optionId, i) => ({
    optionId,
    type: votes[i]?.type ?? ("no" as const),
  }));
};

/**
 * The token from an emailed link: a response's edit token or an invite
 * token. `invite` is the param older invite emails carry.
 */
export const useEditToken = () => {
  const searchParams = useSearchParams();
  return searchParams.get("token") ?? searchParams.get("invite") ?? undefined;
};

type ActionFailure = "tooManyRequests" | "unauthorized" | "unknown";

function toFailureReason(serverError: string | undefined): ActionFailure {
  switch (serverError as AppErrorCode | undefined) {
    case "TOO_MANY_REQUESTS":
      return "tooManyRequests";
    case "UNAUTHORIZED":
      return "unauthorized";
    default:
      return "unknown";
  }
}

type ActionResult<T> = {
  data?: T;
  serverError?: string;
  validationErrors?: unknown;
};

/**
 * Runs an action. A successful write revalidates the poll pages inside the
 * mutation, so the action response carries the re-rendered page and the
 * provider holds fresh props by the time this resolves. Expected failures
 * come back as values from the action; transport and auth failures are
 * folded into the same shape so callers branch once.
 */
function useServerAction<TInput, TData extends { ok: boolean }>(
  action: (input: TInput) => Promise<ActionResult<TData>>,
) {
  const [isPending, setIsPending] = React.useState(false);

  const execute = React.useCallback(
    async (
      input: TInput,
    ): Promise<TData | { ok: false; reason: ActionFailure }> => {
      setIsPending(true);
      try {
        const result = await action(input);
        if (!result.data) {
          return { ok: false, reason: toFailureReason(result.serverError) };
        }
        return result.data;
      } finally {
        setIsPending(false);
      }
    },
    [action],
  );

  return { execute, isPending };
}

export const useAddParticipant = () => useServerAction(addParticipantAction);

export const useUpdateParticipantVotes = () =>
  useServerAction(updateParticipantVotesAction);

export const useRenameParticipant = () =>
  useServerAction(renameParticipantAction);

export const useDeleteParticipant = () =>
  useServerAction(deleteParticipantAction);

export const useAddComment = () => useServerAction(addCommentAction);

export const useDeleteComment = () => useServerAction(deleteCommentAction);

type PollWriteErrorCode =
  | "INAPPROPRIATE_CONTENT"
  | "POLL_SCHEDULED"
  | "TENTATIVE_VOTES_IN_USE"
  | "NO_OPTIONS"
  | "TIME_ZONE_REQUIRED"
  | "TIME_ZONE_LOCKED_BY_VOTES";

/**
 * Explains a poll create or edit the server refused. The forms prevent each
 * of these, so they reach here from a stale form or a concurrent change.
 */
export const usePollWriteErrorToast = () => {
  const { t } = useTranslation();
  return React.useCallback(
    (code: PollWriteErrorCode) => {
      switch (code) {
        case "INAPPROPRIATE_CONTENT":
          toast.error(
            t("inappropriateContent", {
              defaultValue: "Inappropriate content",
            }),
            {
              action: {
                label: t("learnMore", { defaultValue: "Learn more" }),
                onClick: () => {
                  window.open(
                    "https://support.rallly.co/guide/content-moderation",
                    "_blank",
                  );
                },
              },
            },
          );
          break;
        case "POLL_SCHEDULED":
          toast.error(
            t("pollWriteErrorScheduled", {
              defaultValue: "A scheduled poll can't be edited",
            }),
          );
          break;
        case "TENTATIVE_VOTES_IN_USE":
          toast.error(
            t("pollWriteErrorTentativeVotesInUse", {
              defaultValue:
                "Tentative votes can't be turned off once participants have used them",
            }),
          );
          break;
        case "NO_OPTIONS":
          toast.error(
            t("pollWriteErrorNoOptions", {
              defaultValue: "A poll needs at least one option",
            }),
          );
          break;
        case "TIME_ZONE_REQUIRED":
          toast.error(
            t("pollWriteErrorTimeZoneRequired", {
              defaultValue: "A poll with times needs a time zone",
            }),
          );
          break;
        case "TIME_ZONE_LOCKED_BY_VOTES":
          toast.error(
            t("pollOptionsFormSetTimeZoneDisabledHelp", {
              defaultValue:
                "A time zone can't be set after votes have been cast.",
            }),
          );
          break;
      }
    },
    [t],
  );
};

export const useUpdatePollMutation = () => {
  const router = useRouter();
  const showPollWriteError = usePollWriteErrorToast();
  const { executeOrThrow, isPending } = useSafeAction(updatePollAction);
  // Handled here rather than in a hook callback so it runs before the
  // caller's own handling of the result.
  const updatePoll = React.useCallback(
    async (input: Parameters<typeof executeOrThrow>[0]) => {
      const data = await executeOrThrow(input);
      if (!data.ok) {
        showPollWriteError(data.error.code);
        return data;
      }
      // The poll is served from the layout's server props; the edit pages
      // navigate back to it, so the refresh has to precede that navigation.
      router.refresh();
      return data;
    },
    [executeOrThrow, router, showPollWriteError],
  );
  return { executeOrThrow: updatePoll, isPending };
};
