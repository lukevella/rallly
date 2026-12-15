import { FolderIcon } from "lucide-react";
import {
  DataListCell,
  DataListRoot,
  DataListRow,
} from "@/components/data-list";
import { Link } from "@/components/link";
import { Trans } from "@/i18n/client";
import type { ContactGroupDTO } from "../types";
import { ContactGroupActions } from "./contact-group-actions";

/** Every group in the space. A row opens the contacts in it. */
export function ContactGroupsList({
  groups,
  spaceId,
}: {
  groups: ContactGroupDTO[];
  spaceId: string;
}) {
  return (
    <DataListRoot className="grid-cols-[auto_minmax(0,1fr)_auto_auto]">
      {groups.map((group) => (
        <DataListRow key={group.id}>
          <DataListCell>
            <FolderIcon className="size-4 text-muted-foreground" />
          </DataListCell>
          <DataListCell>
            <Link
              href={`/contacts?group=${group.id}`}
              className="truncate text-sm after:absolute after:inset-0 focus-visible:outline-none"
            >
              {group.name}
            </Link>
          </DataListCell>
          <DataListCell className="justify-end text-muted-foreground text-sm tabular-nums">
            <Trans
              i18nKey="contactGroupCount"
              defaults="{count, plural, one {# contact} other {# contacts}}"
              values={{ count: group.contactCount }}
            />
          </DataListCell>
          <DataListCell className="relative z-10">
            <ContactGroupActions spaceId={spaceId} group={group} />
          </DataListCell>
        </DataListRow>
      ))}
    </DataListRoot>
  );
}
