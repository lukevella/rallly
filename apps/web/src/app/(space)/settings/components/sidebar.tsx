"use client";

import { posthog } from "@rallly/posthog/client";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@rallly/ui/sidebar";
import { ArrowUpRightIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { HoverPrefetchLink } from "@/components/hover-prefetch-link";
import { useSettingsMenu } from "@/features/navigation/client";

export function SettingsSidebarMenu() {
  const pathname = usePathname();
  const groups = useSettingsMenu();

  return groups.map((group) => (
    <SidebarGroup key={group.id}>
      <SidebarGroupLabel>
        <span className="truncate">{group.title}</span>
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {group.pages.map((page) => (
            <SidebarMenuItem key={page.id}>
              <SidebarMenuButton
                render={
                  <HoverPrefetchLink
                    href={page.href}
                    className="flex items-center gap-x-2"
                    onClick={
                      page.id === "members"
                        ? () => {
                            posthog?.capture(
                              "space_settings:members_link_click",
                            );
                          }
                        : undefined
                    }
                  />
                }
                isActive={pathname.startsWith(page.href)}
              >
                <page.icon />
                {page.label}
                {page.leavesSettings ? (
                  <ArrowUpRightIcon className="ml-auto" />
                ) : null}
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  ));
}
