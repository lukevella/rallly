"use client";

import { cn } from "@rallly/ui";
import { Badge } from "@rallly/ui/badge";
import {
  createColumnHelper,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import React from "react";
import { DataList } from "@/components/data-list";
import { ListSelectionCheckbox } from "@/components/list-selection";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { useRequiredContext } from "@/components/use-required-context";
import { Trans, useTranslation } from "@/i18n/client";
import type { ContactGroupDTO } from "../group/types";
import type { ContactListItem } from "../types";
import { ContactActions } from "./contact-actions";

function ContactCheckbox({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation();
  return (
    <ListSelectionCheckbox
      id={id}
      label={t("contactsListSelectContact", {
        defaultValue: "Select {contact}",
        contact: name,
      })}
    />
  );
}

const columnHelper = createColumnHelper<ContactListItem>();

// Cells read the groups from here, not from columns built per render: a new
// cell function remounts the row, closing its menu when a group is ticked.
const ContactsListContext = React.createContext<{
  /** Every group in the space, to put contacts in. */
  groups: ContactGroupDTO[];
  spaceId: string;
} | null>(null);
ContactsListContext.displayName = "ContactsListContext";

function ContactActionsCell({ contact }: { contact: ContactListItem }) {
  const { groups, spaceId } = useRequiredContext(ContactsListContext);
  return <ContactActions contact={contact} groups={groups} spaceId={spaceId} />;
}

const MAX_GROUP_BADGES = 2;

/** The first few groups as badges, and how many more there are. */
function ContactGroupBadges({ groups }: { groups: ContactListItem["groups"] }) {
  const rest = groups.slice(MAX_GROUP_BADGES).map(({ name }) => name);
  return (
    <div className="flex w-full min-w-0 gap-1">
      {groups.slice(0, MAX_GROUP_BADGES).map(({ id, name }) => (
        <Badge
          key={id}
          title={name}
          // Caps the long name so the short one beside it stays readable.
          className={cn("min-w-0 shrink", groups.length > 1 && "max-w-1/2")}
        >
          <span className="truncate">{name}</span>
        </Badge>
      ))}
      {rest.length > 0 ? (
        <Badge title={rest.join(", ")}>
          <span aria-hidden>+{rest.length}</span>
          <span className="sr-only">{rest.join(", ")}</span>
        </Badge>
      ) : null}
    </div>
  );
}

const columns = [
  columnHelper.display({
    id: "select",
    header: () => <Trans i18nKey="contactsListSelect" defaults="Select" />,
    cell: ({ row }) => (
      <ContactCheckbox id={row.original.id} name={row.original.name} />
    ),
  }),
  columnHelper.accessor("name", {
    id: "avatar",
    header: () => <Trans i18nKey="contactsListAvatar" defaults="Avatar" />,
    cell: ({ getValue }) => (
      <OptimizedAvatarImage name={getValue()} size="sm" />
    ),
  }),
  // Where the list is too narrow for the email column, the address sits under
  // the name.
  columnHelper.accessor("name", {
    id: "name",
    header: () => <Trans i18nKey="contactsListName" defaults="Name" />,
    meta: { className: "flex-col items-start justify-center" },
    cell: ({ row, getValue }) => (
      <>
        <span className="max-w-full truncate text-sm">{getValue()}</span>
        <span className="@lg:hidden max-w-full truncate text-muted-foreground text-xs">
          {row.original.email}
        </span>
      </>
    ),
  }),
  columnHelper.accessor("groups", {
    id: "groups",
    header: () => <Trans i18nKey="contactGroups" defaults="Groups" />,
    meta: {
      className: "hidden @2xl:flex",
    },
    cell: ({ getValue }) => <ContactGroupBadges groups={getValue()} />,
  }),
  columnHelper.accessor("email", {
    id: "email",
    header: () => <Trans i18nKey="contactsListEmail" defaults="Email" />,
    meta: {
      className: "hidden justify-end text-muted-foreground text-sm @lg:flex",
    },
    cell: ({ getValue }) => <span className="truncate">{getValue()}</span>,
  }),
  columnHelper.display({
    id: "actions",
    header: () => <Trans i18nKey="contactsListActions" defaults="Actions" />,
    cell: ({ row }) => <ContactActionsCell contact={row.original} />,
  }),
];

export function ContactsList({
  contacts,
  groups,
  spaceId,
}: {
  contacts: ContactListItem[];
  groups: ContactGroupDTO[];
  spaceId: string;
}) {
  const context = React.useMemo(() => ({ groups, spaceId }), [groups, spaceId]);
  const table = useReactTable({
    data: contacts,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (contact) => contact.id,
  });

  return (
    // Sized by the list's own width, not the viewport: the sidebar takes a
    // varying share of the screen.
    <ContactsListContext.Provider value={context}>
      <div className="@container">
        <DataList
          table={table}
          className="@2xl:grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,auto)_auto] @lg:grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,auto)_auto] grid-cols-[auto_auto_minmax(0,1fr)_auto]"
        />
      </div>
    </ContactsListContext.Provider>
  );
}
