import { buttonVariants } from "@rallly/ui";
import { GithubIcon, HomeIcon, LifeBuoyIcon, PlusIcon } from "lucide-react";
import { ErrorPage, ErrorPageLinkItem } from "@/components/error-page";
import { InstanceFooterLinks } from "@/components/instance-footer-links";
import { Link } from "@/components/link";
import { Logo } from "@/features/branding/components/logo";
import { loadFooterLinks } from "@/features/instance-settings/loaders";
import { getTranslation } from "@/i18n/server";
import { githubRepoUrl } from "@/lib/constants";
import { isMaintenanceModeEnabled } from "@/lib/maintenance";

export default async function NotFoundPage() {
  const [{ t }, footerLinks] = await Promise.all([
    getTranslation("invite"),
    // Missing assets get here without passing the proxy, so in maintenance
    // mode this page has to render while the database is unreachable.
    isMaintenanceModeEnabled() ? [] : loadFooterLinks(),
  ]);

  return (
    <ErrorPage
      logo={<Logo size="fit" />}
      label={t("notFoundLabel", { defaultValue: "404" })}
      title={t("notFoundTitle", { defaultValue: "Page not found" })}
      description={t("notFoundDescription", {
        defaultValue:
          "Sorry, we couldn't find the page you're looking for. Here are some helpful links instead.",
      })}
      actions={
        <Link
          href="/"
          className={buttonVariants({ size: "lg", variant: "primary" })}
        >
          {t("errorBackToHome", { defaultValue: "Back to home" })}
        </Link>
      }
      footer={
        footerLinks.length > 0 ? (
          <InstanceFooterLinks links={footerLinks} />
        ) : null
      }
    >
      <ErrorPageLinkItem
        href="/"
        icon={<HomeIcon className="size-4 text-muted-foreground" />}
        title={t("errorLinkHome", { defaultValue: "Home" })}
        description={t("errorLinkHomeDescription", {
          defaultValue: "Go back to your dashboard.",
        })}
      />
      <ErrorPageLinkItem
        href="/new"
        icon={<PlusIcon className="size-4 text-muted-foreground" />}
        title={t("errorLinkCreatePoll", { defaultValue: "Create a poll" })}
        description={t("errorLinkCreatePollDescription", {
          defaultValue: "Start scheduling a new meeting.",
        })}
      />
      <ErrorPageLinkItem
        href="https://support.rallly.co"
        icon={<LifeBuoyIcon className="size-4 text-muted-foreground" />}
        title={t("errorLinkSupport", { defaultValue: "Support" })}
        description={t("errorLinkSupportDescription", {
          defaultValue: "Browse our help articles and FAQs.",
        })}
      />
      <ErrorPageLinkItem
        href={githubRepoUrl}
        icon={<GithubIcon className="size-4 text-muted-foreground" />}
        title={t("errorLinkGithub", { defaultValue: "GitHub" })}
        description={t("errorLinkGithubDescription", {
          defaultValue: "Report an issue or check for updates.",
        })}
      />
    </ErrorPage>
  );
}
