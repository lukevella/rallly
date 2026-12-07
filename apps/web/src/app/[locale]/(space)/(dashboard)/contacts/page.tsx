import { ContactRoundIcon, SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import * as z from "zod";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateFooter,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { ListSelectionArea } from "@/components/list-selection";
import {
  PageActions,
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitle,
  PageToolbar,
} from "@/components/page";
import { ContactsNavigationProvider } from "@/features/contact/client";
import { AddContactButton } from "@/features/contact/components/add-contact-button";
import { ContactsActiveFilters } from "@/features/contact/components/contacts-active-filters";
import { ContactsBulkDelete } from "@/features/contact/components/contacts-bulk-delete";
import { ContactsFilterMenu } from "@/features/contact/components/contacts-filter-menu";
import { ContactsList } from "@/features/contact/components/contacts-list";
import { ContactsResults } from "@/features/contact/components/contacts-results";
import { ContactsSearch } from "@/features/contact/components/contacts-search";
import { loadContacts } from "@/features/contact/loaders";
import { contactSourceFilterSchema } from "@/features/contact/schema";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";
import { isFeatureEnabled } from "@/lib/feature-flags/server";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

const searchParamsSchema = z.object({
  // A repeated param arrives as an array; the first value wins
  q: z
    .preprocess((q) => (Array.isArray(q) ? q[0] : q), z.string().optional())
    .transform((q) => q?.trim() || undefined),
  source: contactSourceFilterSchema,
  page: z.coerce.number().int().min(1).catch(1),
});

// No Suspense boundaries here: the data loads under the dashboard's
// loading.tsx, so the page appears once instead of skeleton after skeleton.
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  if (!isFeatureEnabled("contacts")) {
    notFound();
  }

  return (
    <ContactsNavigationProvider>
      <PageShell>
        <PageHeader>
          <PageColumn>
            <PageTitle>
              <Trans i18nKey="contacts" defaults="Contacts" />
            </PageTitle>
            <PageToolbar className="pt-6">
              <ContactsSearch />
              <ContactsFilterMenu />
              <PageActions>
                <AddContactButton />
              </PageActions>
            </PageToolbar>
            <ContactsActiveFilters />
          </PageColumn>
        </PageHeader>
        <PageContent className="pt-2">
          <PageColumn className="pb-8">
            {/* Around the empty states too, so deleting every contact
                doesn't drop focus */}
            <ListSelectionArea>
              <ContactsPageContent searchParams={searchParams} />
            </ListSelectionArea>
          </PageColumn>
        </PageContent>
      </PageShell>
    </ContactsNavigationProvider>
  );
}

async function ContactsPageContent({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const {
    q: query,
    source,
    page,
  } = searchParamsSchema.parse(await searchParams);
  const { spaceId, contacts, hasNextPage, total, asOf } = await loadContacts(
    query,
    source,
    page,
  );

  if (contacts.length > 0) {
    return (
      <ContactsResults
        page={page}
        hasNextPage={hasNextPage}
        bulkActions={
          <ContactsBulkDelete
            spaceId={spaceId}
            query={query}
            source={source}
            total={total}
            asOf={asOf}
          />
        }
      >
        <ContactsList contacts={contacts} />
      </ContactsResults>
    );
  }

  // Past the last page, as after deleting the only contact on it.
  if (page > 1) {
    const params = new URLSearchParams();
    if (query) {
      params.set("q", query);
    }
    if (source !== "all") {
      params.set("source", source);
    }
    redirect(`?${params}`);
  }

  if (query || source !== "all") {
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
          {query ? (
            <Trans
              i18nKey="contactsSearchEmptyDescription"
              defaults="No contacts match “{query}”."
              values={{ query }}
            />
          ) : (
            <Trans
              i18nKey="contactsFilterEmptyDescription"
              defaults="No contacts match this filter."
            />
          )}
        </EmptyStateDescription>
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
          defaults="Save the people you schedule with so you can invite them to a poll in a couple of clicks. Contacts are shared with everyone in this space."
        />
      </EmptyStateDescription>
      <EmptyStateFooter>
        <AddContactButton variant="default" />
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
