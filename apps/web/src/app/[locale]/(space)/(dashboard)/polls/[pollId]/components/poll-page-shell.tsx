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
import type { loadAdminPoll } from "@/features/poll/loaders";
import { PollBreadcrumb } from "./poll-breadcrumb";
import { PollDetails } from "./poll-details";
import { ViewInvitePageButton } from "./poll-status-card";
import { PollStatusLabel } from "./poll-status-label";
import { PollTabs } from "./poll-tabs";

/**
 * The header every poll page shares (title, details, Overview and Results
 * tabs) over the page's own content, which reads the poll from the provider.
 */
export function PollPageShell({
  data: { poll, participants, comments },
  children,
}: {
  data: Awaited<ReturnType<typeof loadAdminPoll>>;
  children: React.ReactNode;
}) {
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
        <PollProvider
          poll={poll}
          participants={participants}
          comments={comments}
          viewerRole="admin"
        >
          <div className="flex items-center gap-2">
            <ViewInvitePageButton inviteLink={poll.inviteLink} />
            <NotificationToggle />
            <PollAdminMenu />
          </div>
        </PollProvider>
      }
    >
      <PageHeader>
        <PageColumn className="max-w-4xl">
          <PageTitle
            id="poll-title"
            showMenuButton={false}
            badge={<PollStatusLabel status={poll.status} />}
          >
            {poll.title}
          </PageTitle>
          <PollDetails poll={poll} />
          <PollTabs pollId={poll.id} />
        </PageColumn>
      </PageHeader>
      <PageContent>
        <PageColumn className="max-w-4xl">
          {/* The page's one vertical rhythm: 24px under the tabs, 40px
              between sections. */}
          <div className="flex flex-col gap-10 px-4 pt-6 pb-16">
            <PollProvider
              poll={poll}
              participants={participants}
              comments={comments}
              viewerRole="admin"
            >
              {children}
            </PollProvider>
          </div>
        </PageColumn>
      </PageContent>
    </PageShell>
  );
}
