import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@rallly/ui/sidebar";
import { ArrowUpRightIcon, LifeBuoyIcon, SettingsIcon } from "lucide-react";
import { Suspense } from "react";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { PastDueAlert } from "@/features/billing/components/past-due-alert";
import { UpdateIndicator } from "@/features/instance-settings/components/update-indicator";
import { LicenseLimitWarning } from "@/features/licensing/components/license-limit-warning";
import {
  CommandMenuProvider,
  SearchButton,
} from "@/features/navigation/components/command-menu";
import { CreateButton } from "@/features/navigation/components/create-button";
import { SpaceDropdown } from "@/features/space/components/space-dropdown";
import { listSpacesForUser } from "@/features/space/data";
import { NavUserAvatar } from "@/features/user/components/nav-user";
import { loadUser } from "@/features/user/loaders";
import { Trans } from "@/i18n/client";
import { IfFeatureEnabled } from "@/lib/feature-flags/client";
import { ControlPanelMenuItem } from "./components/control-panel-menu-item";
import { FeedbackMenuItem } from "./components/feedback-menu-item";
import { SpaceSidebarMenu } from "./components/space-sidebar-menu";
import { SpaceSidebarProvider } from "./components/space-sidebar-provider";
import { UpgradeMenuItem } from "./components/upgrade-menu-item";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await loadUser();
  const spaces = await listSpacesForUser(user.id);
  const dropdownSpaces = spaces.map((space) => ({
    id: space.id,
    name: space.name,
    image: space.image,
    tier: space.tier,
  }));

  return (
    <SpaceSidebarProvider>
      <CommandMenuProvider
        spaces={spaces.map((space) => ({
          id: space.id,
          name: space.name,
          image: space.image,
        }))}
      >
        <Sidebar>
          <SidebarHeader>
            <div className="relative p-2">
              <SpaceDropdown spaces={dropdownSpaces} />
              <div className="absolute top-2 right-2 flex items-center gap-1">
                <CreateButton />
                <SearchButton />
                <NavUserAvatar />
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SpaceSidebarMenu />
          </SidebarContent>
          <SidebarFooter>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  <UpgradeMenuItem />
                  <IfFeatureEnabled feature="feedback">
                    <FeedbackMenuItem />
                  </IfFeatureEnabled>
                  <ControlPanelMenuItem>
                    {/* Admin-only and behind its own boundary: the update
                      check is a network call that must not hold the
                      sidebar back */}
                    {user.role === "admin" ? (
                      <Suspense fallback={null}>
                        <UpdateIndicator />
                      </Suspense>
                    ) : null}
                  </ControlPanelMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      render={<HoverPrefetchLink href="/settings/profile" />}
                    >
                      <SettingsIcon />
                      <Trans i18nKey="settings" defaults="Settings" />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      render={
                        <a
                          href="https://support.rallly.co"
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                    >
                      <LifeBuoyIcon />
                      <Trans i18nKey="support" defaults="Support" />
                      <ArrowUpRightIcon className="ml-auto text-muted-foreground" />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarFooter>
        </Sidebar>
        {/* The document scrolls, not this element: the sidebar is fixed and
          each page's top bar sticks to the viewport. Clipping (not a scroll
          container, so sticky still works) keeps the page enter rise from
          making a short page scroll for a moment. */}
        <SidebarInset
          id="main-content"
          tabIndex={-1}
          className="min-w-0 overflow-y-clip"
        >
          <LicenseLimitWarning />
          <PastDueAlert />
          {children}
        </SidebarInset>
      </CommandMenuProvider>
    </SpaceSidebarProvider>
  );
}
