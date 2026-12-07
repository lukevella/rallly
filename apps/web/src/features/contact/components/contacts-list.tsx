"use client";

import {
  createColumnHelper,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { DataList } from "@/components/data-list";
import { ListSelectionCheckbox } from "@/components/list-selection";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { Trans, useTranslation } from "@/i18n/client";
import type { ContactDTO } from "../types";
import { ContactActions } from "./contact-actions";
import { ContactSourceBadge } from "./contact-source-label";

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

const columnHelper = createColumnHelper<ContactDTO>();

const columns = [
  columnHelper.display({
    id: "select",
    header: () => <Trans i18nKey="contactsListSelect" defaults="Select" />,
    cell: ({ row }) => (
      <ContactCheckbox
        id={row.original.id}
        name={row.original.name ?? row.original.email}
      />
    ),
  }),
  columnHelper.accessor((contact) => contact.name ?? contact.email, {
    id: "avatar",
    header: () => <Trans i18nKey="contactsListAvatar" defaults="Avatar" />,
    cell: ({ getValue }) => (
      <OptimizedAvatarImage name={getValue()} size="sm" />
    ),
  }),
  // An unnamed contact is shown by its address, once. Where the list is too
  // narrow for the email column, the address sits under the name.
  columnHelper.accessor((contact) => contact.name ?? contact.email, {
    id: "name",
    header: () => <Trans i18nKey="contactsListName" defaults="Name" />,
    meta: { className: "flex-col items-start justify-center" },
    cell: ({ row, getValue }) => (
      <>
        <span className="max-w-full truncate text-sm">{getValue()}</span>
        {row.original.name ? (
          <span className="@lg:hidden max-w-full truncate text-muted-foreground text-xs">
            {row.original.email}
          </span>
        ) : null}
      </>
    ),
  }),
  columnHelper.accessor((contact) => (contact.name ? contact.email : null), {
    id: "email",
    header: () => <Trans i18nKey="contactsListEmail" defaults="Email" />,
    meta: {
      className: "hidden justify-end text-muted-foreground text-sm @lg:flex",
    },
    cell: ({ getValue }) => <span className="truncate">{getValue()}</span>,
  }),
  columnHelper.accessor("source", {
    id: "source",
    header: () => <Trans i18nKey="contactsListSource" defaults="Added via" />,
    meta: {
      className: "hidden text-muted-foreground text-sm @lg:flex",
    },
    cell: ({ getValue }) => <ContactSourceBadge source={getValue()} />,
  }),
  columnHelper.display({
    id: "actions",
    header: () => <Trans i18nKey="contactsListActions" defaults="Actions" />,
    cell: ({ row }) => (
      <ContactActions
        contact={{
          id: row.original.id,
          email: row.original.email,
          name: row.original.name,
        }}
      />
    ),
  }),
];

export function ContactsList({ contacts }: { contacts: ContactDTO[] }) {
  const table = useReactTable({
    data: contacts,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (contact) => contact.id,
  });

  return (
    // Sized by the list's own width, not the viewport: the sidebar takes a
    // varying share of the screen.
    <div className="@container">
      <DataList
        table={table}
        className="@lg:grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,auto)_auto_auto] grid-cols-[auto_auto_minmax(0,1fr)_auto]"
      />
    </div>
  );
}
