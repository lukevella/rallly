import { absoluteUrl, shareUrl } from "@rallly/utils/absolute-url";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { InstanceFooterLinks } from "@/components/instance-footer-links";
import type { InviteFrameAnalytics } from "@/components/invite-frame/analytics";
import { CollapsibleDescription } from "@/components/invite-frame/collapsible-description";
import { EventLockup } from "@/components/invite-frame/event-lockup";
import { InviteFrame } from "@/components/invite-frame/invite-frame";
import { InviteSettingsMenu } from "@/components/invite-frame/invite-settings-menu";
import { SessionRefresher } from "@/components/session-refresher";
import { Spinner } from "@/components/spinner";
import { loadInstanceBranding } from "@/features/branding/loaders";
import { loadInstancePolicy } from "@/features/instance-policy/loaders";
import { loadFooterLinks } from "@/features/instance-settings/loaders";
import { PollTimeZoneProvider } from "@/features/poll/client";
import { EventMetaDescription } from "@/features/poll/components/event-meta-description";
import { AccessibleBallot } from "@/features/poll/invite/components/accessible-ballot";
import { InviteOpenRecorder } from "@/features/poll/invite/components/invite-open-recorder";
import { InviteSessionReplay } from "@/features/poll/invite/components/invite-session-replay";
import { PollUnavailable } from "@/features/poll/invite/components/poll-unavailable";
import {
  loadInviteBallot,
  loadOptionalInvitee,
} from "@/features/poll/invite/loaders";
import { loadPollAvailability, loadPollDetails } from "@/features/poll/loaders";
import { PoweredByLink } from "@/features/poll/vote/components/powered-by-link";
import {
  loadOptionalInviteViewerAccess,
  loadOptionalResponder,
  loadVoteComments,
} from "@/features/poll/vote/loaders";
import { SpaceIcon } from "@/features/space/components/space-icon";
import { getTranslation } from "@/i18n/server";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { AdminBar } from "./components/admin-bar";
import { InviteHelp } from "./components/help/invite-help";
import { InviteHelpSheet } from "./components/help/invite-help-sheet";
import { OrganizerAccessLink } from "./components/organizer-access-link";
import { VoteComments, VoteCommentsSheet } from "./components/vote-comments";

type PageProps = {
  params: Promise<{ urlId: string }>;
  searchParams: Promise<{
    token?: string | string[];
    invite?: string | string[];
  }>;
};

function getInviteToken({
  token,
  invite,
}: {
  token?: string | string[];
  invite?: string | string[];
}) {
  // A repeated param arrives as an array. The client reads the first, so does this.
  const first = (value?: string | string[]) =>
    Array.isArray(value) ? value[0] : value;
  return first(token) ?? first(invite);
}

// Started ahead of the availability check, so a branch that returns early may
// never await it. Marked handled so its rejection cannot go unhandled; an
// await still sees the error.
function startEarly<T>(promise: Promise<T>) {
  promise.catch(() => {});
  return promise;
}

async function PageContent({ params, searchParams }: PageProps) {
  const { urlId } = await params;
  const responderRead = startEarly(loadOptionalResponder());
  const footerLinksRead = startEarly(loadFooterLinks());
  const tokenRead = startEarly(searchParams.then(getInviteToken));
  const rest = startEarly(
    Promise.all([
      loadPollDetails(urlId),
      tokenRead.then((token) => loadInviteBallot(urlId, token)),
      tokenRead.then((token) => loadOptionalInvitee(urlId, token)),
      loadInstanceBranding(),
      loadInstancePolicy(),
      loadOptionalInviteViewerAccess(urlId),
      loadVoteComments(urlId),
    ]),
  );

  const availability = await loadPollAvailability(urlId);

  if (!availability) {
    notFound();
  }

  if (availability.unavailable) {
    return (
      <PollUnavailable
        reason={availability.unavailable}
        footerLinks={await footerLinksRead}
      />
    );
  }

  const [
    [
      poll,
      ballot,
      invitee,
      instanceBranding,
      instancePolicy,
      viewerAccess,
      comments,
    ],
    footerLinks,
    token,
  ] = await Promise.all([rest, footerLinksRead, tokenRead]);

  if (!poll || !ballot) {
    notFound();
  }

  const responder = await responderRead;
  const { t } = await getTranslation("invite");

  // Attribution can be turned off per instance or per space.
  const hideAttribution =
    instanceBranding.hideAttribution || (poll.space?.hideAttribution ?? false);
  // Whose identity heads the sidebar: the space's when it brands its polls,
  // or the instance's when the operator's white label replaces every space's.
  const brand = poll.space?.showBranding
    ? { name: poll.space.name, image: poll.space.image }
    : instancePolicy.spaceBrandingAllowed
      ? null
      : { name: instanceBranding.appName, image: instanceBranding.logoIcon };
  // An instance's own links, or the hosted product's policies where they apply.
  const links =
    footerLinks.length > 0 || !isFeatureEnabled("hostedLegalLinks")
      ? footerLinks
      : [
          {
            label: t("voteFooterTerms", { defaultValue: "Terms of use" }),
            href: "https://rallly.co/terms-of-use",
          },
          {
            label: t("voteFooterPrivacy", { defaultValue: "Privacy policy" }),
            href: "https://rallly.co/privacy-policy",
          },
          {
            label: t("voteFooterCookies", { defaultValue: "Cookie policy" }),
            href: "https://rallly.co/cookie-policy",
          },
        ];

  const analytics: InviteFrameAnalytics = {
    category: "poll_vote",
    properties: { poll_id: poll.id },
  };

  const pageControls = (
    <>
      <InviteHelpSheet pollId={poll.id}>
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center">
              <Spinner />
            </div>
          }
        >
          <InviteHelp poll={poll} />
        </Suspense>
      </InviteHelpSheet>
      <InviteSettingsMenu analytics={analytics} />
    </>
  );

  return (
    <>
      <SessionRefresher />
      {isFeatureEnabled("inviteSessionReplay") ? <InviteSessionReplay /> : null}
      {token ? <InviteOpenRecorder pollId={poll.id} token={token} /> : null}
      <InviteFrame
        manageAccessBar={
          viewerAccess === "claim" ? (
            <AdminBar pollId={poll.id} mode="claim" />
          ) : viewerAccess === "manage" ? (
            <AdminBar pollId={poll.id} mode={responder ? "member" : "guest"} />
          ) : null
        }
        controls={
          <>
            {poll.disableComments ? null : (
              <VoteCommentsSheet pollId={poll.id} count={comments.length}>
                <VoteComments
                  pollId={poll.id}
                  comments={comments}
                  canComment={poll.status !== "scheduled"}
                  signedInName={responder?.name}
                  defaultName={ballot.ownResponses[0]?.name}
                />
              </VoteCommentsSheet>
            )}
            {pageControls}
          </>
        }
        footer={
          <>
            {/* On a phone the attribution comes first; from lg it is at the
                foot of the sidebar. */}
            {hideAttribution ? null : (
              <div className="lg:hidden">
                <PoweredByLink
                  pollId={poll.id}
                  spaceId={poll.spaceId}
                  placement="footer"
                />
              </div>
            )}
            {viewerAccess === "recover" ? (
              <OrganizerAccessLink pollId={poll.id} />
            ) : null}
            <InstanceFooterLinks
              links={links}
              className="justify-center gap-y-0 [&_a]:inline-flex [&_a]:h-6 [&_a]:items-center [&_a]:text-xs"
            />
          </>
        }
      >
        <PollTimeZoneProvider
          floating={ballot.floating}
          displayTimeZone={ballot.displayTimeZone}
        >
          <AccessibleBallot
            poll={poll}
            ballot={ballot}
            // The link names its invitee, who may not be the signed in user.
            defaultName={invitee?.name ?? responder?.name}
            defaultEmail={invitee?.email ?? responder?.email}
            showCreatePollPrompt={
              !hideAttribution && isFeatureEnabled("createPollPrompt")
            }
            sidebarFooter={
              hideAttribution ? null : (
                <PoweredByLink
                  pollId={poll.id}
                  spaceId={poll.spaceId}
                  placement="sidebar"
                />
              )
            }
            lockup={
              brand ? (
                <EventLockup
                  icon={
                    <SpaceIcon
                      name={brand.name}
                      src={brand.image ?? undefined}
                      size="lg"
                      className="size-12"
                    />
                  }
                  name={brand.name}
                  title={poll.title}
                />
              ) : null
            }
            description={
              poll.description ? (
                <CollapsibleDescription analytics={analytics}>
                  <EventMetaDescription
                    className="mt-4 text-base/7 text-muted-foreground lg:text-sm/6"
                    content={poll.description}
                  />
                </CollapsibleDescription>
              ) : null
            }
          />
        </PollTimeZoneProvider>
      </InviteFrame>
    </>
  );
}

export default function Page(props: PageProps) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      }
    >
      <PageContent {...props} />
    </Suspense>
  );
}

export async function generateMetadata(props: {
  params: Promise<{ urlId: string }>;
}): Promise<Metadata> {
  const { urlId } = await props.params;
  const availability = await loadPollAvailability(urlId);

  if (!availability) {
    notFound();
  }

  if (availability.unavailable) {
    return {
      title: "Poll unavailable",
      robots: { index: false, follow: false },
    };
  }

  const { title, id, authorName } = availability;

  return {
    title,
    metadataBase: new URL(shareUrl()),
    alternates: { canonical: `/invite/${id}` },
    openGraph: {
      title,
      description: `By ${authorName}`,
      url: `/invite/${id}`,
      images: [
        {
          url: absoluteUrl("/api/og-image-poll", { title, author: authorName }),
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
  };
}
