import { buttonVariants } from "@rallly/ui";
import { ContactRoundIcon, FolderIcon, SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import * as z from "zod";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateFooter,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { Link } from "@/components/link";
import { ListSelectionArea } from "@/components/list-selection";
import {
  PageActions,
  PageColumn,
  PageContent,
  PageToolbar,
} from "@/components/page";
import { ContactsNavigationProvider } from "@/features/contact/client";
import { AddContactButton } from "@/features/contact/components/add-contact-button";
import { ContactsBulkActions } from "@/features/contact/components/contacts-bulk-actions";
import {
  ContactsActiveFilters,
  ContactsFilterMenu,
} from "@/features/contact/components/contacts-filter";
import { ContactsList } from "@/features/contact/components/contacts-list";
import { ContactsResults } from "@/features/contact/components/contacts-results";
import { ContactsSearch } from "@/features/contact/components/contacts-search";
import { ImportContactsButton } from "@/features/contact/components/import-contacts-button";
import { loadContactGroups, loadContacts } from "@/features/contact/loaders";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

const searchParamsSchema = z.object({
  // A repeated param arrives as an array; the first value wins
  q: z
    .preprocess((q) => (Array.isArray(q) ? q[0] : q), z.string().optional())
    .transform((q) => q?.trim() || undefined),
  // Repeated once per group
  group: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => [...new Set([v ?? []].flat())].filter(Boolean)),
  page: z.coerce.number().int().min(1).catch(1),
});

// No Suspense boundaries here: the data loads under this route's loading.tsx,
// so the page appears once instead of skeleton after skeleton.
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <ContactsNavigationProvider>
      <PageContent className="flex flex-col">
        <PageColumn className="flex flex-1 flex-col pb-8">
          <ContactsToolbar searchParams={searchParams} />
          {/* Around the empty states too, so deleting every contact
              doesn't drop focus */}
          <ListSelectionArea>
            <ContactsPageContent searchParams={searchParams} />
          </ListSelectionArea>
        </PageColumn>
      </PageContent>
    </ContactsNavigationProvider>
  );
}

/** Every group, and the ones the list is filtered by. */
async function loadFilteredGroups(groupIds: string[]) {
  const { groups, spaceId } = await loadContactGroups();
  const filtered = groups.filter(({ id }) => groupIds.includes(id));
  return {
    groups,
    spaceId,
    filtered,
    // New contacts join the group the list is filtered by. With several
    // there is no telling which one is meant.
    group: filtered.length === 1 ? filtered[0] : undefined,
  };
}

function listHref({ query, groupIds }: { query?: string; groupIds: string[] }) {
  const params = new URLSearchParams(groupIds.map((id) => ["group", id]));
  if (query) {
    params.set("q", query);
  }
  return `/contacts?${params}`;
}

async function ContactsToolbar({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = searchParamsSchema.parse(await searchParams);
  const { groups, spaceId, group } = await loadFilteredGroups(params.group);

  return (
    <>
      <PageToolbar>
        <div className="flex min-w-60 flex-1 items-center gap-2">
          <ContactsSearch />
          <ContactsFilterMenu groups={groups} />
        </div>
        <PageActions>
          <ImportContactsButton spaceId={spaceId} group={group} />
          <AddContactButton spaceId={spaceId} group={group} />
        </PageActions>
      </PageToolbar>
      <ContactsActiveFilters groups={groups} />
    </>
  );
}

async function ContactsPageContent({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const {
    q: query,
    page,
    group: requestedIds,
  } = searchParamsSchema.parse(await searchParams);
  const { groups, spaceId, filtered, group } =
    await loadFilteredGroups(requestedIds);
  const groupIds = filtered.map(({ id }) => id);

  // Deleted, or in the space that was active before. Kept, it would filter
  // the list with no pill to show or clear it.
  if (groupIds.length < requestedIds.length) {
    redirect(listHref({ query, groupIds }));
  }

  const { contacts, hasNextPage, total, asOf, shared } = await loadContacts(
    query,
    page,
    groupIds.length > 0 ? groupIds : undefined,
  );

  if (contacts.length > 0) {
    return (
      <ContactsResults
        page={page}
        hasNextPage={hasNextPage}
        bulkActions={
          <ContactsBulkActions
            spaceId={spaceId}
            query={query}
            groupIds={groupIds.length > 0 ? groupIds : undefined}
            groups={groups}
            total={total}
            asOf={asOf}
            shared={shared}
          />
        }
      >
        <ContactsList contacts={contacts} groups={groups} spaceId={spaceId} />
      </ContactsResults>
    );
  }

  // Past the last page, as after deleting the only contact on it.
  if (page > 1) {
    redirect(listHref({ query, groupIds }));
  }

  if (query || groupIds.length > 1) {
    return (
      <EmptyState className="h-96">
        <EmptyStateIcon>
          <SearchIcon />
        </EmptyStateIcon>
        <EmptyStateTitle>
          <Trans
            i18nKey="contactsSearchEmptyTitle"
            defaults="No contacts found"
          />
        </EmptyStateTitle>
        <EmptyStateDescription>
          {groupIds.length > 0 ? (
            <Trans
              i18nKey="contactsFilterEmptyDescription"
              defaults="No contacts match your search and filters."
            />
          ) : (
            <Trans
              i18nKey="contactsSearchEmptyDescription"
              defaults="No contacts match “{query}”."
              values={{ query }}
            />
          )}
        </EmptyStateDescription>
        {groupIds.length > 0 ? (
          <EmptyStateFooter>
            <Link
              href="/contacts"
              replace
              scroll={false}
              className={buttonVariants()}
            >
              <Trans i18nKey="clearFilters" defaults="Clear filters" />
            </Link>
          </EmptyStateFooter>
        ) : null}
      </EmptyState>
    );
  }

  if (group) {
    return (
      <EmptyState className="h-96">
        <EmptyStateIcon>
          <FolderIcon />
        </EmptyStateIcon>
        <EmptyStateTitle>
          <Trans
            i18nKey="contactGroupEmptyTitle"
            defaults="No one in this group yet"
          />
        </EmptyStateTitle>
        <EmptyStateDescription>
          <Trans
            i18nKey="contactGroupEmptyDescription"
            defaults="Add people here, or clear the filter, select contacts and choose “Add to group”."
          />
        </EmptyStateDescription>
        <EmptyStateFooter className="flex gap-2">
          <ImportContactsButton spaceId={spaceId} group={group} />
          <AddContactButton spaceId={spaceId} variant="default" group={group} />
        </EmptyStateFooter>
      </EmptyState>
    );
  }

  return (
    <EmptyState className="h-96">
      <EmptyStateIcon>
        <ContactRoundIcon />
      </EmptyStateIcon>
      <EmptyStateTitle>
        <Trans i18nKey="contactsEmptyStateTitle" defaults="No contacts yet" />
      </EmptyStateTitle>
      <EmptyStateDescription>
        <Trans
          i18nKey="contactsEmptyStateDescription"
          defaults="Add or import the people you schedule with, then invite them to polls by name instead of typing their email addresses."
        />
      </EmptyStateDescription>
      <EmptyStateFooter className="flex gap-2">
        <ImportContactsButton spaceId={spaceId} />
        <AddContactButton spaceId={spaceId} variant="default" />
      </EmptyStateFooter>
    </EmptyState>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("contacts", { defaultValue: "Contacts" }),
  };
}
