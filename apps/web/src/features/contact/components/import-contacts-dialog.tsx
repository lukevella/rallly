"use client";

import { cn } from "@rallly/ui";
import { Alert, AlertDescription, AlertTitle } from "@rallly/ui/alert";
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
import { toast } from "@rallly/ui/sonner";
import {
  AlertTriangleIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
} from "lucide-react";
import React from "react";
import { Trans, useTranslation } from "@/i18n/client";
import { toCsv } from "@/lib/csv";
import { useSafeAction } from "@/lib/safe-action/client";
import { importContactsAction } from "../actions";
import {
  CONTACTS_IMPORT_MAX_FILE_SIZE,
  CONTACTS_IMPORT_MAX_ROWS,
} from "../constants";
import { CONTACT_GROUP_MAX_CONTACTS } from "../group/constants";
import { CONTACT_NAME_MAX_LENGTH } from "../schema";
import type { ContactImportReview } from "../types";
import { reviewContactsCsv } from "../utils";

const csvTemplateUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(
  toCsv([
    ["name", "email"],
    ["Jessie Smith", "jessie.smith@example.com"],
  ]),
)}`;

/** Imports contacts from a CSV file, showing the rows it can't save first. */
export function ImportContactsDialog({
  spaceId,
  group,
  ...dialogProps
}: DialogProps & {
  spaceId: string;
  /** A group everyone in the file joins. */
  group?: { id: string; name: string };
}) {
  return (
    <Dialog {...dialogProps}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>
            <Trans i18nKey="importContacts" defaults="Import contacts" />
          </DialogTitle>
          <DialogDescription>
            {group ? (
              <Trans
                i18nKey="importContactsToGroupDescription"
                defaults="Choose a CSV file with a name and an email column. Everyone in the file is added to {group}, including people already in your contacts."
                values={{ group: group.name }}
              />
            ) : (
              <Trans
                i18nKey="importContactsDescription"
                defaults="Choose a CSV file with a name and an email column. People already in your contacts are skipped."
              />
            )}
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so every opening starts afresh. */}
        {/* Keyed by space, so a file reviewed for one space can't be
            imported into the space switched to while the dialog is open. */}
        <ImportContactsForm
          key={spaceId}
          spaceId={spaceId}
          group={group}
          onDone={() => dialogProps.onOpenChange?.(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ImportContactsForm({
  spaceId,
  group,
  onDone,
}: {
  spaceId: string;
  group?: { id: string; name: string };
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [review, setReview] = React.useState<ContactImportReview | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [isReading, setIsReading] = React.useState(false);
  // Only the file chosen last may set the review: an earlier, larger one can
  // finish reading after it.
  const latestRead = React.useRef(0);
  const importContacts = useSafeAction(importContactsAction, {
    invalidates: ["polls.invites.suggestions"],
  });

  const readFile = async (file: File) => {
    const read = ++latestRead.current;
    if (file.size > CONTACTS_IMPORT_MAX_FILE_SIZE) {
      setReview(null);
      setError(
        t("importContactsFileTooLarge", {
          defaultValue:
            "This file is larger than 1 MB. Split it into smaller files and import them one at a time.",
        }),
      );
      return;
    }
    let next: ContactImportReview = { contacts: [], flagged: [] };
    setIsReading(true);
    try {
      next = reviewContactsCsv(await file.text());
    } catch {
      // Unreadable, so there is no one to import.
    }
    if (read !== latestRead.current) {
      return;
    }
    setIsReading(false);
    if (next.contacts.length === 0 && next.flagged.length === 0) {
      setReview(null);
      setError(
        t("importContactsEmpty", {
          defaultValue:
            "No email addresses found. Check that the file is a CSV with an email column.",
        }),
      );
      return;
    }
    setError(null);
    setReview(next);
  };

  const chooseFile = () => fileInputRef.current?.click();

  const isTooLarge =
    review !== null &&
    review.contacts.length >
      (group ? CONTACT_GROUP_MAX_CONTACTS : CONTACTS_IMPORT_MAX_ROWS);

  const submit = async () => {
    if (!review || review.contacts.length === 0 || isTooLarge || isReading) {
      return;
    }
    setError(null);
    try {
      const result = await importContacts.executeOrThrow({
        spaceId,
        contacts: review.contacts,
        groupId: group?.id,
      });
      if (!result.ok && result.reason === "group_full") {
        // Stays open, to choose a smaller file.
        setError(
          t("importContactsGroupFull", {
            defaultValue:
              "A group can have up to {max, number} contacts. Nothing was imported.",
            max: CONTACT_GROUP_MAX_CONTACTS,
          }),
        );
        return;
      }
      if (!result.ok) {
        toast.error(
          result.reason === "group_not_found"
            ? t("importContactsGroupNotFound", {
                defaultValue:
                  "This group no longer exists. Nothing was imported.",
              })
            : t("importContactsSpaceChanged", {
                defaultValue:
                  "You switched to another space. Nothing was imported.",
              }),
        );
        onDone();
        return;
      }
      const description =
        result.skipped > 0
          ? t("importContactsSkipped", {
              defaultValue:
                "{count, plural, one {# was already in your contacts} other {# were already in your contacts}}",
              count: result.skipped,
            })
          : undefined;
      toast.success(
        group
          ? t("contactsAddedToGroup", {
              defaultValue:
                "{count, plural, =0 {Already in {group}} one {# contact added to {group}} other {# contacts added to {group}}}",
              count: result.addedToGroup,
              group: group.name,
            })
          : t("importContactsSuccess", {
              defaultValue:
                "{count, plural, =0 {No new contacts imported} one {Imported # contact} other {Imported # contacts}}",
              count: result.created,
            }),
        { description },
      );
      onDone();
    } catch {
      // useSafeAction reports the error
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is a shortcut for the choose button
    <div
      className="grid gap-4"
      onDragOver={(event) => {
        // Also stops the browser from opening a file dropped here.
        event.preventDefault();
        setIsDragging(!importContacts.isPending);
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
        // The result of a running import belongs to the file on screen.
        if (file && !importContacts.isPending) {
          void readFile(file);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        data-testid="import-contacts-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Choosing the same file again, once corrected, is a change too.
          event.target.value = "";
          if (file) {
            void readFile(file);
          }
        }}
      />

      {review === null ? (
        <div className="flex flex-col items-start gap-3">
          <button
            type="button"
            onClick={chooseFile}
            className={cn(
              "flex w-full flex-col items-center gap-1 rounded-xl border border-input border-dashed bg-muted/50 px-4 py-10 text-center outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
              isDragging && "border-primary bg-accent",
            )}
          >
            <FileSpreadsheetIcon
              aria-hidden="true"
              className="mb-2 size-6 text-muted-foreground"
            />
            <span className="font-medium text-sm">
              <Trans
                i18nKey="importContactsChooseFile"
                defaults="Choose a CSV file"
              />
            </span>
            <span className="text-muted-foreground text-sm">
              <Trans
                i18nKey="importContactsChooseFileHint"
                defaults="Drop a file or click here to choose one."
              />
            </span>
          </button>
          <a
            href={csvTemplateUrl}
            download="rallly-contacts-template.csv"
            className="inline-flex items-center gap-1.5 rounded-sm text-muted-foreground text-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            <DownloadIcon aria-hidden="true" className="size-4" />
            <Trans
              i18nKey="importContactsDownloadTemplate"
              defaults="Download CSV template"
            />
          </a>
        </div>
      ) : (
        <ImportReview
          review={review}
          isTooLarge={isTooLarge}
          isGroup={group !== undefined}
        />
      )}

      {/* Always rendered, so screen readers announce what appears in it. */}
      <p aria-live="polite" className="text-destructive text-sm empty:hidden">
        {error}
      </p>

      <DialogPending when={importContacts.isPending} />
      <DialogFooter>
        {review === null ? (
          <DialogClose render={<Button />}>
            <Trans i18nKey="cancel" defaults="Cancel" />
          </DialogClose>
        ) : (
          <>
            <Button onClick={chooseFile} disabled={importContacts.isPending}>
              <Trans
                i18nKey="importContactsChooseAnother"
                defaults="Choose another file"
              />
            </Button>
            <Button
              variant="primary"
              onClick={submit}
              loading={importContacts.isPending}
              disabled={review.contacts.length === 0 || isTooLarge || isReading}
            >
              <Trans
                i18nKey="importContactsSubmit"
                defaults="{count, plural, one {Import # contact} other {Import # contacts}}"
                values={{ count: review.contacts.length }}
              />
            </Button>
          </>
        )}
      </DialogFooter>
    </div>
  );
}

function ImportReview({
  review,
  isTooLarge,
  isGroup,
}: {
  review: ContactImportReview;
  isTooLarge: boolean;
  isGroup: boolean;
}) {
  return (
    <div className="grid gap-4">
      {isTooLarge ? (
        <Alert variant="error">
          <AlertTriangleIcon />
          <AlertDescription>
            {isGroup ? (
              <Trans
                i18nKey="contactGroupFull"
                defaults="A group can have up to {max, number} contacts"
                values={{ max: CONTACT_GROUP_MAX_CONTACTS }}
              />
            ) : (
              <Trans
                i18nKey="importContactsTooMany"
                defaults="This file has more than {max, number} contacts. Split it into smaller files and import them one at a time."
                values={{ max: CONTACTS_IMPORT_MAX_ROWS }}
              />
            )}
          </AlertDescription>
        </Alert>
      ) : (
        <p className="text-sm">
          <Trans
            i18nKey="importContactsReady"
            defaults="{count, plural, =0 {No contacts are ready to import.} one {# contact is ready to import.} other {# contacts are ready to import.}}"
            values={{ count: review.contacts.length }}
          />
        </p>
      )}
      {review.flagged.length > 0 ? (
        <Alert variant="warning">
          <AlertTriangleIcon />
          <AlertTitle>
            <Trans
              i18nKey="importContactsFlaggedTitle"
              defaults="{count, plural, one {# row won't be imported} other {# rows won't be imported}}"
              values={{ count: review.flagged.length }}
            />
          </AlertTitle>
          <AlertDescription>
            <Trans
              i18nKey="importContactsFlaggedDescription"
              defaults="Fix these rows in the file and choose it again, or import the rest without them."
            />
          </AlertDescription>
        </Alert>
      ) : null}
      {review.flagged.length > 0 ? (
        <ul className="max-h-64 divide-y overflow-y-auto overscroll-contain rounded-xl border text-sm">
          {review.flagged.map((row, index) => (
            <li
              // Rows can repeat exactly, so their position tells them apart.
              // biome-ignore lint/suspicious/noArrayIndexKey: the list never reorders
              key={index}
              className="flex items-baseline justify-between gap-4 px-3 py-2"
            >
              <span className="min-w-0 truncate">
                {row.name ? <span>{row.name} </span> : null}
                <span className="text-muted-foreground">{row.email}</span>
              </span>
              <span className="shrink-0 text-muted-foreground">
                <ProblemLabel row={row} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ProblemLabel({
  row,
}: {
  row: ContactImportReview["flagged"][number];
}) {
  switch (row.problem) {
    case "missingName":
      return (
        <Trans i18nKey="importContactsMissingName" defaults="Name is missing" />
      );
    case "nameTooLong":
      return (
        <Trans
          i18nKey="importContactsNameTooLong"
          defaults="Name is longer than {max} characters"
          values={{ max: CONTACT_NAME_MAX_LENGTH }}
        />
      );
    case "invalidEmail":
      return row.email ? (
        <Trans
          i18nKey="importContactsInvalidEmail"
          defaults="Email is not valid"
        />
      ) : (
        <Trans
          i18nKey="importContactsMissingEmail"
          defaults="Email is missing"
        />
      );
    case "duplicate":
      return (
        <Trans
          i18nKey="importContactsDuplicate"
          defaults="Appears more than once"
        />
      );
  }
}
