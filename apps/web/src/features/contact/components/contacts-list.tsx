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
    cell: ({ row }) => <ContactActions contact={row.original} />,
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
        className="@lg:grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,auto)_auto] grid-cols-[auto_auto_minmax(0,1fr)_auto]"
      />
    </div>
  );
}
