import { FolderIcon, SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import * as z from "zod";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateFooter,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import {
  PageActions,
  PageColumn,
  PageContent,
  PageToolbar,
} from "@/components/page";
import { ContactGroupsList } from "@/features/contact/group/components/contact-groups-list";
import { ContactGroupsSearch } from "@/features/contact/group/components/contact-groups-search";
import { NewContactGroupButton } from "@/features/contact/group/components/new-contact-group-button";
import { loadContactGroups } from "@/features/contact/loaders";
import { Trans } from "@/i18n/client";
import { getTranslation } from "@/i18n/server";

const searchParamsSchema = z.object({
  q: z.string().trim().catch(""),
});

// The data loads under this route's loading.tsx.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { q: query } = searchParamsSchema.parse(await searchParams);
  const { groups, spaceId } = await loadContactGroups();
  const matches = groups.filter(({ name }) =>
    name.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <PageContent className="flex flex-col">
      <PageColumn className="flex flex-1 flex-col pb-8">
        {groups.length > 0 ? (
          <>
            <PageToolbar>
              <ContactGroupsSearch />
              <PageActions>
                <NewContactGroupButton spaceId={spaceId} />
              </PageActions>
            </PageToolbar>
            {matches.length > 0 ? (
              <ContactGroupsList groups={matches} spaceId={spaceId} />
            ) : (
              <EmptyState className="h-96">
                <EmptyStateIcon>
                  <SearchIcon />
                </EmptyStateIcon>
                <EmptyStateTitle>
                  <Trans
                    i18nKey="contactGroupsSearchEmptyTitle"
                    defaults="No groups found"
                  />
                </EmptyStateTitle>
                <EmptyStateDescription>
                  <Trans
                    i18nKey="contactGroupsSearchEmptyDescription"
                    defaults="No groups match “{query}”."
                    values={{ query }}
                  />
                </EmptyStateDescription>
              </EmptyState>
            )}
          </>
        ) : (
          <EmptyState className="h-96">
            <EmptyStateIcon>
              <FolderIcon />
            </EmptyStateIcon>
            <EmptyStateTitle>
              <Trans
                i18nKey="contactGroupsEmptyTitle"
                defaults="No groups yet"
              />
            </EmptyStateTitle>
            <EmptyStateDescription>
              <Trans
                i18nKey="contactGroupsEmptyDescription"
                defaults="Create a group for people you often invite together, like a team or committee. Choose the group when you invite by email to add everyone at once."
              />
            </EmptyStateDescription>
            <EmptyStateFooter>
              <NewContactGroupButton spaceId={spaceId} />
            </EmptyStateFooter>
          </EmptyState>
        )}
      </PageColumn>
    </PageContent>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getTranslation();
  return {
    title: t("contactGroups", { defaultValue: "Groups" }),
  };
}
