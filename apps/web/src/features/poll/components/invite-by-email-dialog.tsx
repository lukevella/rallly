"use client";

import { posthog } from "@rallly/posthog/client";
import { cn, passwordManagerIgnoreProps } from "@rallly/ui";
import { Autocomplete, AutocompleteInput } from "@rallly/ui/autocomplete";
import { Avatar, AvatarFallback } from "@rallly/ui/avatar";
import { Button } from "@rallly/ui/button";
import {
  ComboboxContent,
  ComboboxItem,
  ComboboxList,
} from "@rallly/ui/combobox";
import type { DialogProps } from "@rallly/ui/dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rallly/ui/dialog";
import { toast } from "@rallly/ui/sonner";
import { keepPreviousData } from "@tanstack/react-query";
import {
  DownloadIcon,
  FileSpreadsheetIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import React from "react";
import { useOpenSession } from "@/components/use-open-session";
import { showPayWall } from "@/features/billing/client";
import { useParticipants } from "@/features/poll/client";
import { InviteEmailUsage } from "@/features/poll/components/invite-email-usage";
import { InviteeIdentity } from "@/features/poll/components/invitee-list";
import { sendPollInvitesAction } from "@/features/poll/invite/actions";
import {
  INVITEE_QUERY_MAX_LENGTH,
  MAX_EMAIL_INVITES_PER_BATCH,
} from "@/features/poll/invite/constants";
import {
  parseInviteesCsv,
  parseInviteeText,
} from "@/features/poll/invite/email/utils";
import { inviteeEmailSchema } from "@/features/poll/invite/schema";
import type {
  EmailInviteUsage,
  InviteeSource,
  InviteSuggestions,
  PollInvitee,
} from "@/features/poll/invite/types";
import type { PollStatus } from "@/features/poll/schema";
import { Trans, useTranslation } from "@/i18n/client";
import { toCsv } from "@/lib/csv";
import { useSafeAction } from "@/lib/safe-action/client";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { trpc } from "@/trpc/client";

const MAX_CSV_FILE_SIZE = 1024 * 1024;
const SUGGESTIONS_DEBOUNCE_MS = 150;

const NO_SUGGESTIONS: InviteSuggestions = {
  people: [],
  groups: [],
  hasContacts: false,
};

const csvTemplateUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(
  toCsv([
    ["name", "email"],
    ["Jessie Smith", "jessie.smith@example.com"],
  ]),
)}`;

type Recipient = PollInvitee & {
  source: InviteeSource;
  /** Why the last send left them out. */
  failure: "alreadyInvited" | "alreadyResponded" | "notSent" | null;
};

type RecipientProblem =
  | "invalid"
  | "alreadyInvited"
  | "alreadyResponded"
  | "notSent";

/**
 * Invites people to a poll by email: typed, pasted, from a CSV file or picked
 * from contacts, contact groups and the people in other polls. Nothing is
 * sent until the host has seen the list. Open it with `useSharePollDialog`.
 */
export function InviteByEmailDialog({
  pollId,
  pollStatus,
  inviteUsage,
  ...dialogProps
}: DialogProps & {
  pollId: string;
  pollStatus: PollStatus;
  inviteUsage: EmailInviteUsage | null;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  // Held here, not in the form: the form can outlive a close (it stays
  // mounted through the exit animation) or be replaced by a new one, and
  // either way a send from an earlier opening must not close this one.
  const beginDialogSession = useOpenSession(dialogProps.open ?? false);
  const beginSend = () => {
    const session = beginDialogSession();
    return () => {
      if (session.isCurrent()) {
        dialogProps.onOpenChange?.(false);
      }
    };
  };
  return (
    // A click outside would throw away the list being built; the close button
    // and Escape still close it.
    <Dialog {...dialogProps} disablePointerDismissal>
      <DialogContent
        size="lg"
        // The form grows with the list up to a cap, then the list scrolls.
        // Other states (the limit view) stop at the viewport and scroll.
        className="max-h-full has-data-[slot=invite-form]:max-h-[min(100%,--spacing(140))] *:data-[slot=dialog-scroller]:min-h-0 *:data-[slot=dialog-scroller]:flex-1 not-has-data-[slot=invite-form]:*:data-[slot=dialog-scroller]:overflow-y-auto has-data-[slot=invite-form]:*:data-[slot=dialog-scroller]:grid-rows-[auto_minmax(0,1fr)_auto]"
        // Start in the email field, not on the usage meter in the header. A
        // closed poll disables the field, so focus falls back to the default.
        initialFocus={() =>
          inputRef.current && !inputRef.current.disabled
            ? inputRef.current
            : true
        }
      >
        {/* Mounted only while open, so each opening starts empty. */}
        <InviteByEmailForm
          pollId={pollId}
          pollStatus={pollStatus}
          inviteUsage={inviteUsage}
          inputRef={inputRef}
          beginSend={beginSend}
        />
      </DialogContent>
    </Dialog>
  );
}

function InviteByEmailForm({
  pollId,
  pollStatus,
  inviteUsage,
  inputRef,
  beginSend,
}: {
  pollId: string;
  pollStatus: PollStatus;
  inviteUsage: EmailInviteUsage | null;
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** Call when a send starts; call what it returns once the send succeeds. */
  beginSend: () => () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const fieldRowRef = React.useRef<HTMLDivElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [draft, setDraft] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [recipients, setRecipients] = React.useState<Recipient[]>([]);
  // The list as it is now, for an import that finishes after it has changed.
  const latestRecipients = React.useRef(recipients);
  const updateRecipients = (next: Recipient[]) => {
    latestRecipients.current = next;
    setRecipients(next);
  };
  const [isDragging, setIsDragging] = React.useState(false);

  const { data: invites = [] } = trpc.polls.invites.list.useQuery({ pollId });
  const { participants } = useParticipants();
  // Most people respond through the shared link, so have no invite.
  const respondedEmails = new Set(
    participants.map((participant) => participant.email?.toLowerCase()),
  );
  const inviteStatuses = new Map(
    invites.map((invite) => [invite.email.toLowerCase(), invite.status]),
  );

  const remaining = inviteUsage
    ? Math.max(inviteUsage.limit - inviteUsage.used, 0)
    : null;
  const isOpen = pollStatus === "open";

  const getExisting = (
    email: string,
  ): "alreadyInvited" | "alreadyResponded" | null => {
    if (respondedEmails.has(email)) {
      return "alreadyResponded";
    }
    const status = inviteStatuses.get(email);
    if (status) {
      return status === "responded" ? "alreadyResponded" : "alreadyInvited";
    }
    return null;
  };

  const getProblem = (recipient: Recipient): RecipientProblem | null => {
    if (!inviteeEmailSchema.safeParse(recipient.email).success) {
      return "invalid";
    }
    return getExisting(recipient.email) ?? recipient.failure;
  };

  const rows = recipients.map((recipient) => ({
    recipient,
    problem: getProblem(recipient),
  }));
  // Someone the last send couldn't reach can be tried again.
  const sendable = rows
    .filter(({ problem }) => problem === null || problem === "notSent")
    .map(({ recipient }) => recipient);

  const [isSuggesting, setIsSuggesting] = React.useState(false);
  const query = draft.trim();
  const debouncedQuery = useDebouncedValue(query, SUGGESTIONS_DEBOUNCE_MS);
  const isSearchable = debouncedQuery.length <= INVITEE_QUERY_MAX_LENGTH;
  const { data: recent = NO_SUGGESTIONS, isSuccess: isRecentLoaded } =
    trpc.polls.invites.suggestions.useQuery({ pollId, query: "" });
  const { data: found = NO_SUGGESTIONS, isPlaceholderData } =
    trpc.polls.invites.suggestions.useQuery(
      { pollId, query: debouncedQuery },
      { enabled: isSearchable, placeholderData: keepPreviousData },
    );
  const isCurrent = debouncedQuery === query && !isPlaceholderData;
  const listed = new Set(recipients.map(({ email }) => email));
  // Until the search catches up, narrow what is already here. The last search
  // alone can narrow to nothing, which would close the list and reopen it.
  const matches = (text: string) =>
    !query || isCurrent || text.toLowerCase().includes(query.toLowerCase());
  const suggested = !query
    ? recent
    : isCurrent
      ? found
      : {
          people: [
            ...new Map(
              [...found.people, ...recent.people].map((p) => [p.email, p]),
            ).values(),
          ],
          groups: [
            ...new Map(
              [...found.groups, ...recent.groups].map((g) => [g.id, g]),
            ).values(),
          ],
        };
  const suggestions = [
    ...suggested.groups
      .filter(({ name }) => matches(name))
      .map((group) => ({
        type: "group" as const,
        value: `group:${group.id}`,
        group,
      })),
    ...suggested.people
      .filter(
        ({ email, name }) =>
          !listed.has(email) && matches(`${name ?? ""}\n${email}`),
      )
      .map((invitee) => ({
        type: "person" as const,
        value: invitee.email,
        invitee,
        existing: getExisting(invitee.email),
      }))
      // Someone who can't be invited is worth showing only when searched for.
      .filter(({ existing }) => query || !existing),
  ];

  const isOverAllowance = remaining !== null && sendable.length > remaining;

  const sendInvites = useSafeAction(sendPollInvitesAction);

  // Handled at the call site, not in a hook callback: closing the dialog
  // while a send is pending unmounts this form, and useAction's callbacks do
  // not run after an unmount. The refresh and the toasts must still happen;
  // the form state updates are no-ops once it has gone.
  const handleSendResult = (
    data: Awaited<ReturnType<typeof sendInvites.executeOrThrow>>,
    onSent: () => void,
  ) => {
    // The allowance and the responses are the page's server data.
    router.refresh();

    if (!data.ok) {
      switch (data.reason) {
        case "freeLimit":
          // Spent elsewhere while this was open. The refresh brings the
          // new count, and with it the reason.
          return;
        case "dailyLimit":
          setError(
            t("inviteDialogDailyLimit", {
              defaultValue:
                "{remaining, plural, =0 {You can't send any more invites today} one {You can only send 1 more invite today} other {You can only send # more invites today}}",
              remaining: data.remaining,
            }),
          );
          return;
        case "pollClosed":
          setError(
            t("shareDialogPollClosed", {
              defaultValue: "Reopen the poll to send invites",
            }),
          );
          return;
        default:
          setError(
            t("actionErrorNotFound", {
              defaultValue: "The resource was not found",
            }),
          );
          return;
      }
    }

    const failures = new Map(
      data.results.flatMap(({ email, reason }) =>
        reason ? [[email, reason] as const] : [],
      ),
    );
    const sentCount = data.results.length - failures.size;
    if (sentCount > 0) {
      toast.success(
        t("inviteDialogSent", {
          defaultValue:
            "{count, plural, one {1 invite sent} other {# invites sent}}",
          count: sentCount,
        }),
      );
    }
    if (failures.size === 0) {
      onSent();
      return;
    }

    toast.error(
      t("inviteDialogSomeNotSent", {
        defaultValue:
          "{count, plural, one {1 invite wasn't sent} other {# invites weren't sent}}",
        count: failures.size,
      }),
    );
    const attempted = new Set(data.results.map(({ email }) => email));
    updateRecipients(
      latestRecipients.current.flatMap((recipient) => {
        if (!attempted.has(recipient.email)) {
          return [recipient];
        }
        const reason = failures.get(recipient.email);
        if (!reason) {
          return [];
        }
        return [
          {
            ...recipient,
            failure:
              reason === "alreadyInvited" || reason === "alreadyResponded"
                ? reason
                : ("notSent" as const),
          },
        ];
      }),
    );
  };

  const setTooManyError = () => {
    setError(
      t("inviteDialogTooMany", {
        defaultValue: "You can invite up to {max, number} people at a time",
        max: MAX_EMAIL_INVITES_PER_BATCH,
      }),
    );
  };

  /** False when the list would outgrow what one send can carry. */
  const addRecipients = (invitees: PollInvitee[], source: InviteeSource) => {
    const current = new Map(
      latestRecipients.current.map((recipient) => [recipient.email, recipient]),
    );
    // Newest first, so what was just added is in view in a long list.
    const next = new Map<string, Recipient>();
    for (const { email, name } of invitees) {
      const existing = next.get(email) ?? current.get(email);
      next.set(email, {
        email,
        name: existing?.name ?? name,
        source: existing?.source ?? source,
        failure: existing?.failure ?? null,
      });
    }
    for (const [email, recipient] of current) {
      if (!next.has(email)) {
        next.set(email, recipient);
      }
    }
    // Those who can't be invited again are listed but take up no room.
    const newCount = [...next.keys()].filter(
      (email) => !getExisting(email),
    ).length;
    if (newCount > MAX_EMAIL_INVITES_PER_BATCH) {
      setTooManyError();
      return false;
    }
    setError(null);
    updateRecipients([...next.values()]);
    return true;
  };

  const utils = trpc.useUtils();
  // Counted, as another group can be picked before the first has loaded.
  const [loadingGroupCount, setLoadingGroupCount] = React.useState(0);
  const addGroup = async (groupId: string) => {
    setDraft("");
    setError(null);
    // Out of the way of the people it adds, to look through before sending.
    setIsSuggesting(false);
    setLoadingGroupCount((count) => count + 1);
    try {
      const invitees = await utils.polls.invites.groupInvitees.fetch(
        { pollId, groupId },
        // Someone may have joined or left since it was last picked.
        { staleTime: 0 },
      );
      if (invitees) {
        addRecipients(invitees, "contact_group");
      } else {
        setError(
          t("contactGroupNotFound", {
            defaultValue: "This group no longer exists",
          }),
        );
      }
    } catch {
      // The query cache toasts the error
    } finally {
      setLoadingGroupCount((count) => count - 1);
    }
  };

  /** Adds the addresses in the text and leaves the rest in the field to fix. */
  const addText = (text: string) => {
    const { invitees, invalid } = parseInviteeText(text);
    if (invitees.length > 0 && !addRecipients(invitees, "manual")) {
      // A text field would drop the line breaks and join the addresses.
      setDraft(text.trim().replace(/\s*[\r\n]\s*/g, ", "));
      return;
    }
    setDraft(invalid.join(", "));
    if (invalid.length > 0 || invitees.length === 0) {
      setError(
        t("inviteDialogInvalidEmail", {
          defaultValue: "Enter a valid email address",
        }),
      );
    }
  };

  const importFile = async (file: File) => {
    let invitees: PollInvitee[] = [];
    if (file.size <= MAX_CSV_FILE_SIZE) {
      try {
        invitees = parseInviteesCsv(await file.text());
      } catch {
        // Unreadable, so there is no one to add.
      }
    }
    posthog?.capture("poll_share:csv_import", {
      poll_id: pollId,
      invitee_count: invitees.length,
    });
    if (invitees.length === 0) {
      setError(
        t("inviteDialogCsvEmpty", {
          defaultValue:
            "No email addresses found. Check that the file is a CSV with an email column.",
        }),
      );
      return;
    }
    addRecipients(invitees, "csv");
  };

  const chooseFile = () => fileInputRef.current?.click();

  const send = () => {
    // Text still in the field was meant to be invited too, so it joins the
    // list for the host to see before anything goes out.
    if (draft.trim()) {
      addText(draft);
      inputRef.current?.focus();
      return;
    }
    // Removing an invite elsewhere makes its invitee sendable again, so a list
    // that fit when it was built can outgrow one send.
    if (sendable.length > MAX_EMAIL_INVITES_PER_BATCH) {
      setTooManyError();
      return;
    }
    setError(null);
    const onSent = beginSend();
    sendInvites
      .executeOrThrow({
        pollId,
        invitees: sendable.map(({ email, name, source }) => ({
          email,
          name,
          source,
        })),
        hasSuggestions: isRecentLoaded
          ? recent.groups.length > 0 ||
            recent.hasContacts ||
            recent.people.some(({ email }) => !getExisting(email))
          : undefined,
      })
      .then(
        (data) => handleSendResult(data, onSent),
        // useSafeAction reports the error
        () => {},
      );
  };

  const header = (
    <DialogHeader>
      {/* Centred on the close button beside it. */}
      <div className="-my-1.5 flex h-7 items-center justify-between gap-3">
        <DialogTitle>
          <Trans
            i18nKey="shareDialogInviteByEmail"
            defaults="Invite by email"
          />
        </DialogTitle>
        {inviteUsage ? <InviteEmailUsage usage={inviteUsage} /> : null}
      </div>
    </DialogHeader>
  );

  if (inviteUsage && remaining === 0 && isOpen) {
    return (
      <>
        {header}
        <InviteLimitReached usage={inviteUsage} pollId={pollId} />
      </>
    );
  }

  const isDisabled = !isOpen || sendInvites.isPending;

  return (
    <>
      {header}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is a shortcut for the import button */}
      <div
        data-slot="invite-form"
        className="flex min-h-0 min-w-0 flex-col gap-4"
        onDragOver={(event) => {
          // Also stops the browser from opening a file dropped here.
          event.preventDefault();
          setIsDragging(!isDisabled);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) {
            setIsDragging(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          const file = event.dataTransfer.files[0];
          if (file && !isDisabled) {
            void importFile(file);
          }
        }}
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setIsSuggesting(false);
            addText(draft);
            inputRef.current?.focus();
          }}
        >
          <label htmlFor="invite-dialog-emails" className="sr-only">
            <Trans i18nKey="inviteDialogEmails" defaults="Email addresses" />
          </label>
          <div ref={fieldRowRef} className="flex min-w-0 gap-2">
            <Autocomplete
              // Already filtered, and picking adds to the list below instead
              // of filling the field.
              mode="none"
              items={suggestions}
              itemToStringValue={({ value }) => value}
              openOnInputClick
              // So Enter adds what was typed unless a suggestion was chosen
              // with the arrow keys.
              highlightItemOnHover={false}
              open={isSuggesting && suggestions.length > 0 && !isDisabled}
              onOpenChange={(open, { reason }) => {
                // Stays open after picking someone, to pick the next.
                if (reason !== "item-press") {
                  setIsSuggesting(open);
                }
              }}
              value={draft}
              onValueChange={(value, { reason }) => {
                if (reason === "item-press") {
                  const picked = suggestions.find(
                    (suggestion) => suggestion.value === value,
                  );
                  if (picked?.type === "group") {
                    void addGroup(picked.group.id);
                  } else if (picked) {
                    const { email, name, source } = picked.invitee;
                    if (addRecipients([{ email, name }], source)) {
                      setDraft("");
                    }
                  }
                  return;
                }
                setDraft(value);
                setError(null);
                if (reason === "input-change") {
                  // Results can arrive after the keystroke that asked.
                  setIsSuggesting(true);
                }
              }}
            >
              <AutocompleteInput
                ref={inputRef}
                id="invite-dialog-emails"
                className="flex-1"
                // Not type="email", which rejects several addresses and names.
                type="text"
                inputMode="email"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                {...passwordManagerIgnoreProps}
                placeholder={
                  recent.groups.length > 0
                    ? t("inviteDialogGroupsPlaceholder", {
                        defaultValue: "Enter a name, group or email",
                      })
                    : recent.people.length > 0 || recent.hasContacts
                      ? t("inviteDialogPeoplePlaceholder", {
                          defaultValue: "Enter a name or email",
                        })
                      : t("inviteDialogEmailsPlaceholder", {
                          defaultValue: "Paste or enter emails here",
                        })
                }
                disabled={isDisabled}
                aria-invalid={error && draft ? true : undefined}
                aria-describedby={
                  !isOpen
                    ? "invite-dialog-closed-reason"
                    : error
                      ? "invite-dialog-error"
                      : undefined
                }
                onPaste={(event) => {
                  const { selectionStart, selectionEnd } = event.currentTarget;
                  const text =
                    draft.slice(0, selectionStart ?? draft.length) +
                    event.clipboardData.getData("text") +
                    draft.slice(selectionEnd ?? draft.length);
                  // A text field drops line breaks, which would join the
                  // addresses of a pasted column into one.
                  if (
                    /[\r\n]/.test(text.trim()) ||
                    (!draft.trim() &&
                      parseInviteeText(text).invitees.length > 1)
                  ) {
                    event.preventDefault();
                    addText(text);
                  }
                }}
              />
              {/* As wide as the list it covers. */}
              <ComboboxContent anchor={fieldRowRef}>
                <ComboboxList className="max-h-[min(--spacing(62),var(--available-height))]">
                  {(suggestion: (typeof suggestions)[number]) => (
                    <ComboboxItem
                      key={suggestion.value}
                      value={suggestion}
                      disabled={
                        suggestion.type === "person" &&
                        suggestion.existing !== null
                      }
                      // Fades the person but not the reason they can't be picked.
                      className="gap-3 px-2 hover:bg-popover-accent data-disabled:opacity-100 data-disabled:[&>:not(:last-child)]:opacity-50"
                    >
                      {suggestion.type === "group" ? (
                        <GroupIdentity
                          name={suggestion.group.name}
                          contactCount={suggestion.group.contactCount}
                        />
                      ) : (
                        <>
                          <InviteeIdentity
                            email={suggestion.invitee.email}
                            name={suggestion.invitee.name}
                          />
                          {suggestion.existing ? (
                            <RecipientProblemLabel
                              problem={suggestion.existing}
                            />
                          ) : null}
                        </>
                      )}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Autocomplete>
            <Button type="submit" disabled={isDisabled || !draft.trim()}>
              <Trans i18nKey="inviteDialogAdd" defaults="Add" />
            </Button>
          </div>
        </form>

        {!isOpen ? (
          <p
            id="invite-dialog-closed-reason"
            className="text-muted-foreground text-sm"
          >
            <Trans
              i18nKey="shareDialogPollClosed"
              defaults="Reopen the poll to send invites"
            />
          </p>
        ) : null}

        {/* Always rendered, so screen readers announce what appears in it. */}
        <p
          id="invite-dialog-error"
          aria-live="polite"
          className="-mt-2 text-destructive text-sm empty:hidden"
        >
          {error}
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          data-testid="invite-csv-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Choosing the same file again, once corrected, is a change too.
            event.target.value = "";
            if (file) {
              void importFile(file);
            }
          }}
        />

        {rows.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <button
              type="button"
              onClick={chooseFile}
              disabled={isDisabled}
              className={cn(
                "flex w-full flex-col items-center gap-1 rounded-xl border border-input border-dashed bg-muted/50 px-4 py-10 text-center outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
                isDragging && "border-primary bg-accent",
              )}
            >
              <FileSpreadsheetIcon
                aria-hidden="true"
                className="mb-2 size-6 text-muted-foreground"
              />
              <span className="font-medium text-sm">
                <Trans
                  i18nKey="inviteDialogImportCsv"
                  defaults="Import CSV file"
                />
              </span>
              <span className="text-muted-foreground text-sm">
                <Trans
                  i18nKey="inviteDialogImportCsvHint"
                  defaults="Drop a file or click here to choose one."
                />
              </span>
            </button>
            <a
              href={csvTemplateUrl}
              download="rallly-invite-template.csv"
              className="inline-flex items-center gap-1.5 rounded-sm text-muted-foreground text-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              <DownloadIcon aria-hidden="true" className="size-4" />
              <Trans
                i18nKey="inviteDialogDownloadTemplate"
                defaults="Download CSV template"
              />
            </a>
          </div>
        ) : (
          <ul
            aria-label={t("inviteDialogRecipients", {
              defaultValue: "People to invite",
            })}
            className={cn(
              "-mx-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2",
              // Runs into the gap above the footer so rows scroll under its
              // edge; the padding keeps that gap when the list is short.
              "last:-mb-6 last:pb-6",
              isDragging && "bg-accent",
            )}
          >
            {rows.map(({ recipient, problem }) => (
              <RecipientRow
                key={recipient.email}
                email={recipient.email}
                name={recipient.name}
                problem={problem}
                disabled={isDisabled}
                onRemove={() => {
                  setError(null);
                  updateRecipients(
                    latestRecipients.current.filter(
                      (other) => other.email !== recipient.email,
                    ),
                  );
                  // The button that had focus is gone with its row.
                  inputRef.current?.focus();
                }}
              />
            ))}
          </ul>
        )}

        {isOverAllowance ? (
          <div
            id="invite-dialog-over-allowance"
            className="flex flex-col items-start gap-3 rounded-lg border bg-muted/50 p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm">
              <Trans
                i18nKey="inviteDialogOverAllowance"
                defaults="{remaining, plural, one {You have 1 free invite left.} other {You have # free invites left.}} Remove {excess, plural, one {1 person} other {# people}} or upgrade for unlimited invites."
                values={{ remaining, excess: sendable.length - remaining }}
              />
            </p>
            <Button
              size="sm"
              className="shrink-0"
              onClick={() => showPayWall({ from: "invite-limit", pollId })}
            >
              <Trans i18nKey="upgradeToPro" defaults="Upgrade to Pro" />
            </Button>
          </div>
        ) : null}
      </div>

      <DialogFooter>
        {rows.length > 0 ? (
          <Button
            variant="ghost"
            className="sm:mr-auto"
            disabled={isDisabled}
            onClick={chooseFile}
          >
            <FileSpreadsheetIcon data-icon="inline-start" aria-hidden="true" />
            <Trans i18nKey="inviteDialogImportCsv" defaults="Import CSV file" />
          </Button>
        ) : null}
        {/* The button's spinner says the same to everyone else. */}
        <output className="sr-only">
          {loadingGroupCount > 0 ? (
            <span id="invite-dialog-adding-group">
              <Trans
                i18nKey="inviteDialogAddingGroup"
                defaults="Adding people from the group…"
              />
            </span>
          ) : null}
        </output>
        <Button
          variant="primary"
          loading={sendInvites.isPending || loadingGroupCount > 0}
          disabled={
            isDisabled ||
            loadingGroupCount > 0 ||
            sendable.length === 0 ||
            isOverAllowance
          }
          aria-describedby={
            loadingGroupCount > 0
              ? "invite-dialog-adding-group"
              : isOverAllowance
                ? "invite-dialog-over-allowance"
                : undefined
          }
          onClick={send}
        >
          <Trans
            i18nKey="inviteDialogSend"
            defaults="{count, plural, =0 {Send invites} one {Send 1 invite} other {Send # invites}}"
            values={{ count: sendable.length }}
          />
        </Button>
      </DialogFooter>
    </>
  );
}

/** Takes the same shape as a person, so both line up in one list. */
function GroupIdentity({
  name,
  contactCount,
}: {
  name: string;
  contactCount: number;
}) {
  return (
    <>
      <Avatar aria-hidden="true">
        <AvatarFallback>
          <UsersIcon className="size-4" />
        </AvatarFallback>
      </Avatar>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{name}</span>
        <span className="block truncate text-muted-foreground text-xs">
          <Trans
            i18nKey="inviteDialogGroupSize"
            defaults="{count, plural, one {# person} other {# people}}"
            values={{ count: contactCount }}
          />
        </span>
      </span>
    </>
  );
}

function RecipientRow({
  email,
  name,
  problem,
  disabled,
  onRemove,
}: {
  email: string;
  name: string | null;
  problem: RecipientProblem | null;
  disabled: boolean;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  return (
    <li className="flex min-h-12 items-center gap-3 px-2 py-1.5">
      <InviteeIdentity email={email} name={name} />
      {problem ? <RecipientProblemLabel problem={problem} /> : null}
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0"
        disabled={disabled}
        aria-label={t("inviteDialogRemove", {
          defaultValue: "Remove {email}",
          email,
        })}
        onClick={onRemove}
      >
        <XIcon aria-hidden="true" />
      </Button>
    </li>
  );
}

function RecipientProblemLabel({ problem }: { problem: RecipientProblem }) {
  return (
    <span
      className={cn(
        "shrink-0 text-xs",
        problem === "invalid" || problem === "notSent"
          ? "text-destructive"
          : "text-amber-700 dark:text-amber-400",
      )}
    >
      {
        {
          invalid: (
            <Trans
              i18nKey="inviteDialogProblemInvalid"
              defaults="Invalid email"
            />
          ),
          alreadyInvited: (
            <Trans
              i18nKey="inviteDialogProblemInvited"
              defaults="Already invited"
            />
          ),
          alreadyResponded: (
            <Trans
              i18nKey="inviteDialogProblemResponded"
              defaults="Already responded"
            />
          ),
          notSent: (
            <Trans
              i18nKey="inviteDialogProblemNotSent"
              defaults="Couldn't send"
            />
          ),
        }[problem]
      }
    </span>
  );
}

/**
 * Stands in for the form once the free allowance is spent:
 * a form that can only be refused is never shown.
 */
function InviteLimitReached({
  usage,
  pollId,
}: {
  usage: EmailInviteUsage;
  pollId: string;
}) {
  const { limit } = usage;
  React.useEffect(() => {
    posthog?.capture("poll_share:invite_limit_view", {
      poll_id: pollId,
      allowance_limit: limit,
    });
  }, [pollId, limit]);
  return (
    <div
      className="flex flex-col items-start gap-3 rounded-lg border bg-muted/50 p-4"
      data-testid="invite-limit-reached"
    >
      <div className="space-y-1">
        <p className="font-medium text-sm">
          <Trans
            i18nKey="inviteLimitReachedTitle"
            defaults="No free invites left"
          />
        </p>
        <p className="text-muted-foreground text-sm">
          <Trans
            i18nKey="inviteLimitReachedDescription"
            defaults="You've used your {limit, number} free invites. Upgrade this space to Pro for unlimited email invites."
            values={{ limit }}
          />
        </p>
      </div>
      <Button
        size="sm"
        variant="primary"
        onClick={() => showPayWall({ from: "invite-limit", pollId })}
      >
        <Trans i18nKey="upgradeToPro" defaults="Upgrade to Pro" />
      </Button>
    </div>
  );
}
