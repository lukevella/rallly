import type React from "react";
import {
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitle,
} from "@/components/page";
import { PollProvider, PollTimeZoneProvider } from "@/features/poll/client";
import { PollAdminMenu } from "@/features/poll/components/poll-admin-menu";
import { MutedPollMetadata } from "@/features/poll/components/poll-notifications";
import { PollStatusLabel } from "@/features/poll/components/poll-status-label";
import type { loadManagedPoll } from "@/features/poll/loaders";
import type { Assignee } from "@/features/space/member/components/assign-member-dialog";
import { PollBreadcrumb } from "./poll-breadcrumb";
import { PollMetadata } from "./poll-metadata";
import { ViewInvitePageButton } from "./poll-status-card";
import { PollTabs } from "./poll-tabs";

type AdminPollData = Awaited<ReturnType<typeof loadManagedPoll>>;

/**
 * The header every poll tab shares (title and the tabs), rendered by the
 * poll's layout so it stays put while the tab's content loads.
 */
export function PollPageShell({
  data,
  members,
  children,
}: {
  data: AdminPollData;
  /** Who can take over the poll. */
  members: Assignee[];
  children: React.ReactNode;
}) {
  const { poll } = data;
  return (
    <PageShell
      menuInNav
      nav={
        <PollBreadcrumb
          title={poll.title}
          status={<PollStatusLabel status={poll.status} />}
        />
      }
      navActions={
        <PollAdminProvider data={data}>
          <div className="flex items-center gap-2">
            {/* The overview already links to the invite page; on a phone the
                bar keeps its width for the title. */}
            <div className="max-md:hidden">
              <ViewInvitePageButton inviteLink={poll.inviteLink} />
            </div>
            <PollAdminMenu members={members} />
          </div>
        </PollAdminProvider>
      }
    >
      <PageHeader>
        <PageColumn>
          <PageTitle id="poll-title" showMenuButton={false} wrap>
            {poll.title}
          </PageTitle>
          <PollMetadata
            poll={poll}
            notifications={
              <PollAdminProvider data={data}>
                <MutedPollMetadata />
              </PollAdminProvider>
            }
          />
        </PageColumn>
      </PageHeader>
      {/* Outside PageHeader so it sticks for the whole page, under the top
          bar (h-12, md:h-14), on the bar's background. The border runs edge
          to edge; the tabs' underline overlaps it. */}
      <div className="sticky top-12 z-20 mt-5 border-border border-b bg-sidebar md:top-14">
        <PageColumn>
          <PollTabs pollId={poll.id} />
        </PageColumn>
      </div>
      <PageContent>
        <PageColumn>
          {/* The page's one vertical rhythm: 24px under the tabs, 32px
              between sections. --page-gutter matches the title's px-4;
              panels bleed past it on a phone (see PollPanel). */}
          <div className="flex flex-col gap-8 px-(--page-gutter) pt-6 pb-16 [--page-gutter:--spacing(4)]">
            {children}
          </div>
        </PageColumn>
      </PageContent>
    </PageShell>
  );
}

/**
 * The poll as the host sees it, for a tab's content, its times in the zone
 * the poll resolves to. Each tab provides its own read so the content never
 * runs on the layout's older copy.
 */
export function PollAdminProvider({
  data: { poll, participants },
  children,
}: {
  data: AdminPollData;
  children: React.ReactNode;
}) {
  return (
    <PollProvider poll={poll} participants={participants}>
      <PollTimeZoneProvider
        floating={poll.floating}
        displayTimeZone={poll.displayTimeZone}
      >
        {children}
      </PollTimeZoneProvider>
    </PollProvider>
  );
}
