import type React from "react";
import {
  PageColumn,
  PageContent,
  PageHeader,
  PageShell,
  PageTitle,
} from "@/components/page";
import { PollProvider } from "@/features/poll/client";
import { NotificationToggle } from "@/features/poll/components/notification-toggle";
import { PollAdminMenu } from "@/features/poll/components/poll-admin-menu";
import type { loadManagedPoll } from "@/features/poll/loaders";
import { PollBreadcrumb } from "./poll-breadcrumb";
import { PollMetadata } from "./poll-metadata";
import { ViewInvitePageButton } from "./poll-status-card";
import { PollStatusLabel } from "./poll-status-label";
import { PollTabs } from "./poll-tabs";

type AdminPollData = Awaited<ReturnType<typeof loadManagedPoll>>;

/**
 * The header every poll tab shares (title and the tabs), rendered by the
 * poll's layout so it stays put while the tab's content loads.
 */
export function PollPageShell({
  data,
  children,
}: {
  data: AdminPollData;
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
            <ViewInvitePageButton inviteLink={poll.inviteLink} />
            <NotificationToggle />
            <PollAdminMenu />
          </div>
        </PollAdminProvider>
      }
    >
      <PageHeader>
        <PageColumn>
          <PageTitle id="poll-title" showMenuButton={false}>
            {poll.title}
          </PageTitle>
          <PollMetadata poll={poll} />
          <PollTabs pollId={poll.id} />
        </PageColumn>
      </PageHeader>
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
 * The poll as the host sees it, for a tab's content. Each tab provides its
 * own read so the content never runs on the layout's older copy.
 */
export function PollAdminProvider({
  data: { poll, participants, comments },
  children,
}: {
  data: AdminPollData;
  children: React.ReactNode;
}) {
  return (
    <PollProvider
      poll={poll}
      participants={participants}
      comments={comments}
      viewerRole="admin"
    >
      {children}
    </PollProvider>
  );
}
