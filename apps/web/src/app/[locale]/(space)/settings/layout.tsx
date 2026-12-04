import { buttonVariants } from "@rallly/ui";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
  SidebarTrigger,
} from "@rallly/ui/sidebar";
import { ArrowLeftIcon, MenuIcon } from "lucide-react";
import type React from "react";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { PastDueAlert } from "@/features/billing/components/past-due-alert";
import {
  SettingsSearchButton,
  SettingsSearchProvider,
} from "@/features/navigation/components/settings-search";
import { NavUserAvatar } from "@/features/user/components/nav-user";
import { Trans } from "@/i18n/client";
import { SettingsSidebarMenu } from "./components/sidebar";

export default function Layout({ children }: { children?: React.ReactNode }) {
  return (
    <SidebarProvider>
      <SettingsSearchProvider>
        <Sidebar>
          <SidebarHeader>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem className="flex items-center gap-3">
                    <HoverPrefetchLink
                      href="/"
                      className={buttonVariants({
                        variant: "ghost",
                        size: "icon",
                      })}
                    >
                      <ArrowLeftIcon className="text-muted-foreground" />
                      <span className="sr-only">
                        <Trans i18nKey="back" defaults="Back" />
                      </span>
                    </HoverPrefetchLink>
                    <span className="font-medium text-sm">
                      <Trans i18nKey="settings" defaults="Settings" />
                    </span>
                    <div className="ml-auto flex items-center gap-1">
                      <SettingsSearchButton />
                      <NavUserAvatar />
                    </div>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarHeader>
          <SidebarSeparator />
          <SidebarContent>
            <SettingsSidebarMenu />
          </SidebarContent>
        </Sidebar>
        <SidebarInset id="main-content" tabIndex={-1}>
          <PastDueAlert />
          <div className="flex flex-1 flex-col">
            <header className="sticky top-0 z-10 border-b bg-sidebar/90 p-3 backdrop-blur-xs md:hidden">
              <div className="flex items-center gap-3">
                <HoverPrefetchLink
                  href="/"
                  className={buttonVariants({
                    variant: "ghost",
                    size: "icon",
                  })}
                >
                  <ArrowLeftIcon className="text-muted-foreground" />
                  <span className="sr-only">
                    <Trans i18nKey="back" defaults="Back" />
                  </span>
                </HoverPrefetchLink>
                <span className="font-medium text-sm">
                  <Trans i18nKey="settings" defaults="Settings" />
                </span>
                <SidebarTrigger className="ml-auto size-9 shrink-0">
                  <MenuIcon className="size-5" />
                </SidebarTrigger>
              </div>
            </header>
            <div className="flex-1 p-4 lg:py-12">{children}</div>
          </div>
        </SidebarInset>
      </SettingsSearchProvider>
    </SidebarProvider>
  );
}
