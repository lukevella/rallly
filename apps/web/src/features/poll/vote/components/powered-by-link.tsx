"use client";
import { posthog } from "@rallly/posthog/client";
import { Link } from "@/components/link";
import LogoWordmark from "@/features/branding/assets/logo.svg";
import { DEFAULT_APP_NAME } from "@/features/branding/constants";
import { Trans } from "@/i18n/client";

/** The attribution, muted like a watermark. Client only because the click is tracked. */
export function PoweredByLink({
  pollId,
  spaceId,
  placement,
}: {
  pollId: string;
  spaceId: string | null;
  placement: "sidebar" | "footer";
}) {
  return (
    <Link
      className="inline-flex min-h-6 shrink-0 items-center gap-2 whitespace-nowrap font-normal text-muted-foreground text-xs transition-colors hover:text-foreground"
      href="https://rallly.co?utm_source=rallly&utm_medium=poll&utm_campaign=powered_by"
      onClick={() => {
        posthog?.capture("poll_footer:powered_by_link_click", {
          pollId,
          spaceId,
          placement,
          $groups: {
            poll: pollId,
            ...(spaceId ? { space: spaceId } : {}),
          },
        });
      }}
    >
      <Trans ns="invite" i18nKey="poweredBy" defaults="Powered by" />
      <LogoWordmark aria-hidden="true" className="h-3.5 w-auto" />
      <span className="sr-only"> {DEFAULT_APP_NAME}</span>
    </Link>
  );
}
