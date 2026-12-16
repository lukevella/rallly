import { cn } from "@rallly/ui";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { InstanceFooterLinks } from "@/components/instance-footer-links";
import { SessionRefresher } from "@/components/session-refresher";
import { Spinner } from "@/components/spinner";
import { ThemeToggle } from "@/components/theme-toggle";
import { loadInstanceBranding } from "@/features/branding/loaders";
import { loadInstancePolicy } from "@/features/instance-policy/loaders";
import { loadFooterLinks } from "@/features/instance-settings/loaders";
import { PollTimeZoneProvider } from "@/features/poll/client";
import { EventMetaDescription } from "@/features/poll/components/event-meta-description";
import { AccessibleBallot } from "@/features/poll/invite/components/accessible-ballot";
import { InviteOpenRecorder } from "@/features/poll/invite/components/invite-open-recorder";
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
import { getTranslation } from "@/i18n/server";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { AdminBar } from "./components/admin-bar";
import { CollapsibleDescription } from "./components/collapsible-description";
import { EventLockup } from "./components/event-lockup";
import { InviteHelp } from "./components/help/invite-help";
import { InviteHelpSheet } from "./components/help/invite-help-sheet";
import { OrganizerAccessLink } from "./components/organizer-access-link";
import { VoteComments, VoteCommentsSheet } from "./components/vote-comments";
import { VoteLanguageSelect } from "./components/vote-language-select";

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
      getTranslation(),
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
      { t },
      comments,
    ],
    footerLinks,
    token,
  ] = await Promise.all([rest, footerLinksRead, tokenRead]);

  if (!poll || !ballot) {
    notFound();
  }

  const responder = await responderRead;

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

  // In the header from lg, at the foot of the page below it.
  const pageControls = (
    <>
      <VoteLanguageSelect pollId={poll.id} />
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
      <ThemeToggle />
    </>
  );

  return (
    <>
      <SessionRefresher />
      {token ? <InviteOpenRecorder pollId={poll.id} token={token} /> : null}
      {viewerAccess === "claim" || viewerAccess === "login" ? (
        <AdminBar pollId={poll.id} mode={viewerAccess} />
      ) : viewerAccess === "manage" ? (
        <AdminBar pollId={poll.id} mode={responder ? "member" : "guest"} />
      ) : null}
      {/* Positioned so the phone header pins to it, below the host's bar. From
          lg the card and ballot size to the screen, less the bar's height. */}
      <div className="relative flex min-h-0 flex-1 flex-col lg:[[data-admin-bar]+&]:[--admin-bar:3rem]">
        {/* First in the reading order, and outside the card from lg. */}
        <header
          className={cn(
            "shrink-0 pt-4 lg:flex lg:h-16 lg:items-center lg:pt-0",
            // Only the toggles: beside the brand's icon rather than a row of their own.
            brand && "max-lg:absolute max-lg:top-0 max-lg:right-0",
          )}
        >
          <div className="flex items-start gap-x-3 px-4 lg:w-full lg:items-center lg:gap-x-4 lg:px-4">
            {/* Below lg the title lives here, unless a brand heads the sidebar. */}
            {brand ? null : (
              <h1 className="min-w-0 flex-1 text-balance py-0.5 font-semibold text-xl tracking-tight lg:hidden">
                {poll.title}
              </h1>
            )}
            {/* Beside the title, only as tall as its buttons, so the row adds no
                space under a one line title. */}
            <div
              className={cn(
                "ml-auto flex h-12 shrink-0 items-center gap-1",
                !brand && "max-lg:h-9",
              )}
            >
              {poll.disableComments ? null : (
                <VoteCommentsSheet pollId={poll.id} count={comments.length}>
                  <VoteComments
                    pollId={poll.id}
                    comments={comments}
                    canComment={!poll.event}
                    signedInName={responder?.name}
                    defaultName={ballot.ownResponses[0]?.name}
                  />
                </VoteCommentsSheet>
              )}
              <div className="flex items-center gap-1 max-lg:hidden">
                {pageControls}
              </div>
            </div>
          </div>
        </header>
        {/* From lg the sidebar and answers sit in a card. Main sets its size: as
          tall as the screen, and never taller than it is wide. */}
        <div
          data-invite-card
          className="flex flex-col lg:mx-auto lg:my-auto lg:max-h-[calc(100dvh_-_9rem_-_var(--admin-bar,0px))] lg:w-fit lg:max-w-[calc(100%-2rem)] lg:flex-none lg:shrink lg:overflow-hidden lg:rounded-2xl lg:border lg:bg-card lg:shadow-xs"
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
                    name={brand.name}
                    image={brand.image}
                    title={poll.title}
                  />
                ) : null
              }
              description={
                poll.description ? (
                  <CollapsibleDescription pollId={poll.id}>
                    <EventMetaDescription
                      className="mt-6 text-base/7 text-muted-foreground lg:text-sm/6"
                      content={poll.description}
                    />
                  </CollapsibleDescription>
                ) : null
              }
            />
          </PollTimeZoneProvider>
        </div>
        {/* Last in the reading order, and outside the card from lg. On a phone the
          attribution comes first; from lg it moves to the foot of the sidebar. */}
        <footer className="flex w-full shrink-0 flex-col items-center gap-6 px-4 pt-4 pb-10 text-xs lg:h-20 lg:flex-row lg:justify-center lg:py-0">
          {/* Below lg the page's own controls leave the header to the poll. */}
          <div className="flex items-center gap-1 lg:hidden">
            {pageControls}
          </div>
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
        </footer>
      </div>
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
    metadataBase: new URL(absoluteUrl()),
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
