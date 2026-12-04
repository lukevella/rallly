"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { mutationOptions } from "@next-safe-action/adapter-tanstack-query";
import { cn, passwordManagerIgnoreProps } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@rallly/ui/input-group";
import { toast } from "@rallly/ui/sonner";
import { useMutation } from "@tanstack/react-query";
import { MailIcon } from "lucide-react";
import React from "react";
import { useForm } from "react-hook-form";
import { AnimatedHeight } from "@/components/animated-height";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateFooter,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { Spinner } from "@/components/spinner";
import { showPayWall, useIsFree } from "@/features/billing/client";
import { ProBadge } from "@/features/billing/components/pro-badge";
import type { InviteeRowStatus } from "@/features/poll/components/invitee-list";
import {
  InviteeListPreview,
  InviteeRow,
} from "@/features/poll/components/invitee-list";
import { sendPollInviteAction } from "@/features/poll/invite/actions";
import type { SendPollInviteResult } from "@/features/poll/invite/mutations";
import { sendPollInviteSchema } from "@/features/poll/invite/schema";
import type { EmailInviteUsage } from "@/features/poll/invite/types";
import { requiresProForEmailInvites } from "@/features/poll/invite/utils";
import type { PollStatus } from "@/features/poll/schema";
import { useUser } from "@/features/user/client";
import { Trans, useTranslation } from "@/i18n/client";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { formatDate } from "@/lib/datetime/format";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { trpc } from "@/trpc/client";

export const INVITE_EMAIL_INPUT_ID = "share-dialog-email";

type Row = {
  id: string;
  email: string;
  status: InviteeRowStatus;
  inviteUrl?: string;
};

// Same rule as the server, so a client accepted address is never refused
const inviteFormSchema = sendPollInviteSchema.pick({ email: true });
type InviteFormValues = { email: string };

/**
 * The list is fetched when the dialog mounts rather than with the page: most
 * page views never open it. The send action's success refetches it, which is
 * what replaces an optimistic "Sending" row with the real one.
 */
export function InviteByEmail({
  pollId,
  pollStatus,
  usage = null,
  onSendResult,
  scrollList = true,
}: {
  pollId: string;
  pollStatus: PollStatus;
  /** The space's monthly allowance, where the container knows it. */
  usage?: EmailInviteUsage | null;
  /** Every send's outcome, so a container can show what it spent. */
  onSendResult?: (result: SendPollInviteResult) => void;
  /** Off where the container scrolls, as in a sheet, so there's one scroll area. */
  scrollList?: boolean;
}) {
  const { user } = useUser();
  const isFree = useIsFree();
  const isQuotaEnforced = useFeatureFlag("emailInviteQuota");
  const requiresPro = requiresProForEmailInvites({
    enforced: isQuotaEnforced,
    tier: isFree ? "hobby" : "pro",
  });
  const { t } = useTranslation();
  // Set by a refusal, for containers that don't know the allowance up front.
  const [exhaustedUsage, setExhaustedUsage] =
    React.useState<EmailInviteUsage | null>(null);
  const limitUsage =
    exhaustedUsage ?? (usage && usage.used >= usage.limit ? usage : null);

  const isGuest = !user || user.isGuest;
  const invitesQuery = trpc.polls.invites.list.useQuery(
    { pollId: pollId },
    { enabled: !isGuest },
  );
  const invites = invitesQuery.data ?? [];
  const isOpen = pollStatus === "open";

  const form = useForm<InviteFormValues>({
    resolver: zodResolver(inviteFormSchema),
    defaultValues: { email: "" },
  });
  const [sending, setSending] = React.useState<string[]>([]);
  const [announcement, setAnnouncement] = React.useState("");
  const announceTimeout = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const invitedEmails = React.useMemo(
    () => new Set(invites.map((invite) => invite.email.toLowerCase())),
    [invites],
  );

  const rows: Row[] = [
    ...sending
      .filter((address) => !invitedEmails.has(address))
      .map((address) => ({
        id: `sending:${address}`,
        email: address,
        status: "sending" as const,
      })),
    ...invites,
  ];

  const announce = (message: string) => {
    if (announceTimeout.current) {
      clearTimeout(announceTimeout.current);
    }
    setAnnouncement("");
    announceTimeout.current = setTimeout(() => setAnnouncement(message), 30);
  };

  React.useEffect(
    () => () => {
      if (announceTimeout.current) {
        clearTimeout(announceTimeout.current);
      }
    },
    [],
  );

  const countLabel = (count: number) =>
    t("shareDialogInvitedCount", {
      defaultValue: "{count, plural, one {# invited} other {# invited}}",
      count,
    });

  const sendInvite = useMutation(
    mutationOptions(sendPollInviteAction, {
      onSuccess: async (data, input) => {
        onSendResult?.(data);
        if (data.ok) {
          announce(
            t("shareDialogInviteSent", {
              defaultValue: "Invite sent to {email}",
              email: input.email,
            }),
          );
          // The optimistic row lives until the refreshed server list carries
          // it. Joins the refetch every successful write already starts.
          await invitesQuery.refetch({ cancelRefetch: false });
          setSending((prev) =>
            prev.filter((address) => address !== input.email),
          );
          return;
        }
        setSending((prev) => prev.filter((address) => address !== input.email));
        const messages = {
          alreadyInvited: t("shareDialogAlreadyInvited", {
            defaultValue: "{email} is already invited",
            email: input.email,
          }),
          alreadyResponded: t("shareDialogAlreadyResponded", {
            defaultValue: "{email} has already responded",
            email: input.email,
          }),
          dailyLimit: t("shareDialogDailyLimit", {
            defaultValue: "You've reached today's limit of 100 invites",
          }),
          monthlyLimit: t("shareDialogMonthlyLimit", {
            defaultValue:
              "This space has reached its invite limit for the month",
          }),
          pollClosed: t("shareDialogPollClosed", {
            defaultValue: "Reopen the poll to send invites",
          }),
          sendFailed: t("shareDialogSendFailed", {
            defaultValue: "Couldn't send to {email}. Try again.",
            email: input.email,
          }),
          notFound: t("actionErrorNotFound", {
            defaultValue: "The resource was not found",
          }),
          paymentRequired: t("actionErrorPaymentRequired", {
            defaultValue: "You need to upgrade to perform this action",
          }),
        };
        // The form gives way to the reason and the way out.
        if (data.reason === "monthlyLimit" && data.usage) {
          setExhaustedUsage(data.usage);
          announce(messages.monthlyLimit);
          return;
        }
        toast.error(messages[data.reason]);
        announce(messages[data.reason]);
        if (data.reason === "sendFailed") {
          form.setValue("email", input.email);
        }
      },
      onError: (_error, input) => {
        setSending((prev) => prev.filter((address) => address !== input.email));
        form.setValue("email", input.email);
      },
    }),
  );

  const onInvalid = () => {
    announce(
      t("shareDialogInvalidEmail", {
        defaultValue: "Enter a single valid email address",
      }),
    );
    form.setFocus("email");
  };

  const onValid = ({ email: address }: InviteFormValues) => {
    if (requiresPro) {
      showPayWall({ from: "invite-dialog", pollId: pollId });
      return;
    }
    if (rows.some((row) => row.email.toLowerCase() === address)) {
      const message = t("shareDialogAlreadyInvited", {
        defaultValue: "{email} is already invited",
        email: address,
      });
      toast(message);
      announce(message);
      form.setFocus("email");
      return;
    }
    setSending((prev) => [address, ...prev]);
    form.reset();
    form.setFocus("email");
    sendInvite.mutate({ pollId, email: address });
  };

  return (
    <div className="min-w-0">
      {limitUsage && isOpen ? (
        <InviteLimitReached usage={limitUsage} pollId={pollId} />
      ) : (
        <form
          onSubmit={form.handleSubmit(onValid, onInvalid)}
          className="flex min-w-0 gap-2"
          noValidate
        >
          <label htmlFor={INVITE_EMAIL_INPUT_ID} className="sr-only">
            <Trans i18nKey="emailAddress" defaults="Email address" />
          </label>
          <InputGroup className="min-w-0 flex-1">
            <InputGroupAddon>
              <MailIcon />
            </InputGroupAddon>
            <InputGroupInput
              {...form.register("email")}
              id={INVITE_EMAIL_INPUT_ID}
              type="email"
              inputMode="email"
              autoComplete="off"
              {...passwordManagerIgnoreProps}
              placeholder="jessie.smith@example.com"
              disabled={!isOpen}
              aria-invalid={form.formState.errors.email ? true : undefined}
              aria-describedby={
                isOpen ? undefined : "share-dialog-closed-reason"
              }
            />
          </InputGroup>
          <Button
            type="submit"
            // A space without an allowance gets the pay wall, not a send, so
            // the button stays quiet
            variant={requiresPro ? "default" : "primary"}
            disabled={!isOpen}
            aria-describedby={isOpen ? undefined : "share-dialog-closed-reason"}
          >
            <Trans i18nKey="shareDialogSendInvite" defaults="Send invite" />
            {requiresPro ? <ProBadge /> : null}
          </Button>
        </form>
      )}
      {!isOpen ? (
        <p
          id="share-dialog-closed-reason"
          className="mt-3 text-muted-foreground text-sm"
        >
          <Trans
            i18nKey="shareDialogPollClosed"
            defaults="Reopen the poll to send invites"
          />
        </p>
      ) : null}

      <AnimatedHeight className="mt-3">
        {invitesQuery.isLoading ? (
          <div className="relative mt-2">
            <InviteeListPreview />
            <output
              aria-label={t("loading", { defaultValue: "Loading..." })}
              className="absolute inset-0 grid place-items-center backdrop-blur-[2px]"
            >
              <Spinner />
            </output>
          </div>
        ) : invitesQuery.isError ? (
          <div className="relative mt-2">
            <InviteeListPreview />
            <EmptyState className="absolute inset-0 py-0 backdrop-blur-[2px]">
              <EmptyStateIcon>
                <MailIcon />
              </EmptyStateIcon>
              <EmptyStateTitle>
                <Trans
                  i18nKey="shareDialogInvitesLoadFailed"
                  defaults="Couldn't load invites"
                />
              </EmptyStateTitle>
              <EmptyStateFooter className="mt-3">
                <Button
                  size="sm"
                  onClick={() => invitesQuery.refetch()}
                  disabled={invitesQuery.isFetching}
                >
                  <Trans i18nKey="tryAgain" defaults="Try again" />
                </Button>
              </EmptyStateFooter>
            </EmptyState>
          </div>
        ) : rows.length === 0 ? (
          <div className="relative mt-2">
            <InviteeListPreview />
            <EmptyState className="absolute inset-0 py-0 backdrop-blur-[2px]">
              <EmptyStateIcon>
                <MailIcon />
              </EmptyStateIcon>
              <EmptyStateTitle>
                <Trans
                  i18nKey="shareDialogNoInvitesTitle"
                  defaults="No one invited yet"
                />
              </EmptyStateTitle>
              <EmptyStateDescription>
                <Trans
                  i18nKey="shareDialogNoInvitesDescription"
                  defaults="Enter an address above to send the first invite."
                />
              </EmptyStateDescription>
            </EmptyState>
          </div>
        ) : (
          <>
            <h4 id="share-dialog-invited-heading" className="sr-only">
              {countLabel(rows.length)}
            </h4>
            <ul
              aria-labelledby="share-dialog-invited-heading"
              className={cn(
                "-mx-1.5 px-1.5",
                scrollList && "max-h-72 min-h-0 overflow-y-auto",
              )}
            >
              {rows.map((row) => (
                <InviteeRow
                  key={row.id}
                  email={row.email}
                  status={row.status}
                  inviteId={row.inviteUrl ? row.id : undefined}
                  inviteUrl={row.inviteUrl}
                />
              ))}
            </ul>
          </>
        )}
      </AnimatedHeight>

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

/**
 * Stands in for the form once a free space has spent its monthly allowance:
 * a form that can only be refused is never shown.
 */
function InviteLimitReached({
  usage,
  pollId,
}: {
  usage: EmailInviteUsage;
  pollId: string;
}) {
  const { locale } = useDateTimeConfig();
  return (
    <div
      className="flex flex-col items-start gap-3 rounded-lg border bg-muted/50 p-4"
      data-testid="invite-limit-reached"
    >
      <div className="space-y-1">
        <p className="font-medium text-sm">
          <Trans
            i18nKey="inviteLimitReachedTitle"
            defaults="No email invites left this month"
          />
        </p>
        <p className="text-muted-foreground text-sm">
          <Trans
            i18nKey="inviteLimitReachedDescription"
            defaults="This space has used its {limit, number} free invites. They reset {date}. Upgrade to Pro for unlimited email invites."
            values={{
              limit: usage.limit,
              // The month turns over at midnight UTC.
              date: formatDate(usage.resetsAt, { preset: "monthDay", locale }),
            }}
          />
        </p>
      </div>
      <Button
        size="sm"
        variant="primary"
        onClick={() => showPayWall({ from: "invite-dialog", pollId })}
      >
        <Trans i18nKey="upgradeToPro" defaults="Upgrade to Pro" />
      </Button>
    </div>
  );
}
