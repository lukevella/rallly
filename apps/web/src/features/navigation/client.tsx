"use client";

import { subject } from "@casl/ability";
import type { LucideIcon } from "lucide-react";
import {
  BarChart2Icon,
  BellIcon,
  BoltIcon,
  CalendarIcon,
  ContactRoundIcon,
  CreditCardIcon,
  HomeIcon,
  KeyIcon,
  LockIcon,
  PanelsTopLeftIcon,
  Settings2Icon,
  ShapesIcon,
  SlidersHorizontalIcon,
  UserIcon,
  UsersIcon,
  VideoIcon,
  WebhookIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import React from "react";
import { canUseContacts } from "@/features/contact/utils";
import { useInstancePolicy } from "@/features/instance-policy/client";
import { SEARCH_INDEX_STALE_TIME } from "@/features/navigation/constants";
import { useSpace } from "@/features/space/client";
import { useAuthedUser } from "@/features/user/client";
import { useTranslation } from "@/i18n/client";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { trpc } from "@/trpc/client";

export interface NavigationItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: string | number;
  children?: NavigationItem[];
  isActive?: boolean;
  external?: boolean;
}

export interface NavigationSection {
  id: string;
  title?: string;
  items: NavigationItem[];
}

export interface NavigationConfig {
  sections: NavigationSection[];
}

export const useSpaceMenu = () => {
  const { t } = useTranslation();
  const pathname = usePathname();
  const { data: space } = useSpace();
  // The members page is a management surface (inviting, roles, the
  // collaboration setting); members meet the roster through in-context
  // pickers instead.
  const isAdmin = space.role === "admin";
  const isContactsEnabled = canUseContacts(space);
  const config = React.useMemo<NavigationConfig>(
    () => ({
      sections: [
        {
          id: "main",
          items: [
            {
              id: "home",
              label: t("home", { defaultValue: "Home" }),
              href: "/",
              icon: HomeIcon,
              isActive: pathname === "/",
            },
            {
              id: "polls",
              label: t("polls", { defaultValue: "Polls" }),
              href: "/polls",
              icon: BarChart2Icon,
              isActive: pathname === "/polls",
            },
            ...(isContactsEnabled
              ? [
                  {
                    id: "contacts",
                    label: t("contacts", { defaultValue: "Contacts" }),
                    href: "/contacts",
                    icon: ContactRoundIcon,
                    isActive:
                      pathname === "/contacts" ||
                      pathname.startsWith("/contacts/"),
                  },
                ]
              : []),
            ...(isAdmin
              ? [
                  {
                    id: "members",
                    label: t("members", { defaultValue: "Members" }),
                    href: "/members",
                    icon: UsersIcon,
                    isActive: pathname === "/members",
                  },
                ]
              : []),
          ],
        },
      ],
    }),
    [pathname, t, isAdmin, isContactsEnabled],
  );

  return React.useMemo(
    () => ({
      config,
    }),
    [config],
  );
};

type CommandMenuContextValue = {
  open: () => void;
};

export const CommandMenuContext =
  React.createContext<CommandMenuContextValue | null>(null);

export const useCommandMenu = () => {
  const context = React.useContext(CommandMenuContext);
  if (!context) {
    throw new Error("useCommandMenu must be used within a CommandMenuProvider");
  }
  return context;
};

// Warms the command menu's search index before it opens, so the first
// keystroke already filters locally.
export const useSearchIndexPrefetch = () => {
  const utils = trpc.useUtils();
  const { data: space } = useSpace();
  const spaceId = space.id;
  return React.useCallback(() => {
    void utils.search.index.prefetch(
      { spaceId },
      { staleTime: SEARCH_INDEX_STALE_TIME },
    );
  }, [utils, spaceId]);
};

export type SettingsSection = {
  id: string;
  label: string;
};

export type SettingsPage = {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  // Settings shown on the page, so search can find a setting by its own
  // name rather than the page it lives on
  sections: SettingsSection[];
  // Opens a page outside the settings area
  leavesSettings?: boolean;
};

export type SettingsGroup = {
  id: "account" | "space" | "developer";
  title: string;
  pages: SettingsPage[];
};

/**
 * The settings pages the viewer can use, grouped as the settings sidebar
 * shows them. The settings sidebar, the settings search and the command menu
 * all read this one list.
 */
export const useSettingsMenu = (): SettingsGroup[] => {
  const { t } = useTranslation();
  const { data: space, getMemberAbility } = useSpace();
  const user = useAuthedUser();
  const {
    spacesAlwaysShared,
    spaceBrandingAllowed,
    spaceAttributionConfigurable,
  } = useInstancePolicy();
  const isEmailLoginEnabled = useFeatureFlag("emailLogin");
  const isCalendarsEnabled = useFeatureFlag("calendars");
  const isConferencingEnabled = useFeatureFlag("conferencing");
  const isEventTypesEnabled = useFeatureFlag("eventTypes");
  const isBillingEnabled = useFeatureFlag("billing");
  const isApiEnabled = useFeatureFlag("api");
  const isWebhooksEnabled = useFeatureFlag("webhooks");
  const isAdmin = space.role === "admin";
  const isOwner = space.ownerId === user.id;
  const canDeleteSpace = getMemberAbility().can(
    "delete",
    subject("Space", { ...space }),
  );

  return React.useMemo(() => {
    const account: SettingsPage[] = [
      {
        id: "profile",
        label: t("profile", { defaultValue: "Profile" }),
        href: "/settings/profile",
        icon: UserIcon,
        sections: [
          { id: "name", label: t("name", { defaultValue: "Name" }) },
          {
            id: "email",
            label: t("profileEmailAddress", { defaultValue: "Email address" }),
          },
          {
            id: "delete-account",
            label: t("deleteAccount", { defaultValue: "Delete account" }),
          },
        ],
      },
      {
        id: "preferences",
        label: t("preferences", { defaultValue: "Preferences" }),
        href: "/settings/preferences",
        icon: Settings2Icon,
        sections: [
          {
            id: "language",
            label: t("language", { defaultValue: "Language" }),
          },
          {
            id: "time-zone",
            label: t("timeZone", { defaultValue: "Time zone" }),
          },
          {
            id: "time-format",
            label: t("timeFormat", { defaultValue: "Time format" }),
          },
          {
            id: "start-of-week",
            label: t("startOfWeek", { defaultValue: "Start of week" }),
          },
          { id: "theme", label: t("theme", { defaultValue: "Theme" }) },
        ],
      },
      {
        id: "notifications",
        label: t("notifications", { defaultValue: "Notifications" }),
        href: "/settings/notifications",
        icon: BellIcon,
        sections: [
          {
            id: "new-response",
            label: t("notifyNewResponse", { defaultValue: "New response" }),
          },
          {
            id: "new-comment",
            label: t("notifyNewComment", { defaultValue: "New comment" }),
          },
        ],
      },
      {
        id: "security",
        label: t("security", { defaultValue: "Security" }),
        href: "/settings/security",
        icon: LockIcon,
        // The security page shows neither when sign in is SSO only
        sections: isEmailLoginEnabled
          ? [
              {
                id: "password",
                label: t("password", { defaultValue: "Password" }),
              },
              {
                id: "linked-accounts",
                label: t("linkedAccounts", { defaultValue: "Linked accounts" }),
              },
            ]
          : [],
      },
      ...(isCalendarsEnabled
        ? [
            {
              id: "calendars",
              label: t("calendars", { defaultValue: "Calendars" }),
              href: "/settings/calendars",
              icon: CalendarIcon,
              sections: [
                {
                  id: "default-calendar",
                  label: t("defaultCalendar", {
                    defaultValue: "Default calendar",
                  }),
                },
              ],
            },
          ]
        : []),
      ...(isConferencingEnabled
        ? [
            {
              id: "conferencing",
              label: t("conferencing", { defaultValue: "Conferencing" }),
              href: "/settings/conferencing",
              icon: VideoIcon,
              sections: [],
            },
          ]
        : []),
      {
        id: "spaces",
        label: t("spaces", { defaultValue: "Spaces" }),
        href: "/settings/spaces",
        icon: PanelsTopLeftIcon,
        sections: [],
      },
    ];

    const spacePages: SettingsPage[] = [
      {
        id: "general",
        label: t("general", { defaultValue: "General" }),
        href: "/settings/general",
        icon: BoltIcon,
        sections: [
          { id: "details", label: t("details", { defaultValue: "Details" }) },
          { id: "logo", label: t("logo", { defaultValue: "Logo" }) },
          // Mirrors the branding section: the instance can own branding,
          // and attribution is not always configurable
          ...(spaceBrandingAllowed
            ? [
                {
                  id: "custom-branding",
                  label: t("customBranding", {
                    defaultValue: "Custom branding",
                  }),
                },
                {
                  id: "primary-color",
                  label: t("primaryColor", { defaultValue: "Primary color" }),
                },
                ...(spaceAttributionConfigurable
                  ? [
                      {
                        id: "remove-attribution",
                        label: t("removeAttribution", {
                          defaultValue: "Remove attribution",
                        }),
                      },
                    ]
                  : []),
              ]
            : []),
          ...(!spacesAlwaysShared
            ? [
                {
                  id: "collaboration",
                  label: t("collaboration", {
                    defaultValue: "Collaboration",
                  }),
                },
              ]
            : []),
          ...(!isOwner
            ? [
                {
                  id: "leave-space",
                  label: t("leaveSpace", { defaultValue: "Leave space" }),
                },
              ]
            : []),
          ...(canDeleteSpace
            ? [
                {
                  id: "delete-space",
                  label: t("deleteSpace", { defaultValue: "Delete space" }),
                },
              ]
            : []),
        ],
      },
      // The members page is a management surface; members meet the roster
      // through in-context pickers instead.
      ...(isAdmin
        ? [
            {
              id: "members",
              label: t("members", { defaultValue: "Members" }),
              href: "/members",
              icon: UsersIcon,
              sections: [],
              leavesSettings: true,
            },
          ]
        : []),
      ...(isEventTypesEnabled
        ? [
            {
              id: "event-types",
              label: t("eventTypes", { defaultValue: "Event Types" }),
              href: "/settings/event-types",
              icon: ShapesIcon,
              sections: [],
            },
          ]
        : []),
      // Owner only: no one else can act on billing, so the entry is hidden
      // rather than leading to a denied page
      ...(isBillingEnabled && isOwner
        ? [
            {
              id: "billing",
              label: t("billing", { defaultValue: "Billing" }),
              href: "/settings/billing",
              icon: CreditCardIcon,
              sections: [],
            },
          ]
        : []),
    ];

    // Owner only: a member has no self-serve path to the developer surface. A
    // free space still sees the entries; each page offers the upgrade.
    const developer: SettingsPage[] =
      isOwner && isApiEnabled
        ? [
            {
              id: "api-keys",
              label: t("apiKeys", { defaultValue: "API keys" }),
              href: "/settings/api-keys",
              icon: KeyIcon,
              sections: [],
            },
            ...(isWebhooksEnabled
              ? [
                  {
                    id: "webhooks",
                    label: t("webhooks", { defaultValue: "Webhooks" }),
                    href: "/settings/webhooks",
                    icon: WebhookIcon,
                    sections: [],
                  },
                  {
                    id: "advanced",
                    label: t("advanced", { defaultValue: "Advanced" }),
                    href: "/settings/advanced",
                    icon: SlidersHorizontalIcon,
                    sections: [
                      {
                        id: "self-managed-participant-emails",
                        label: t("selfManagedEmails", {
                          defaultValue: "Self-managed participant emails",
                        }),
                      },
                    ],
                  },
                ]
              : []),
          ]
        : [];

    const groups: SettingsGroup[] = [
      {
        id: "account",
        title: t("account", { defaultValue: "Account" }),
        pages: account,
      },
      { id: "space", title: space.name, pages: spacePages },
      {
        id: "developer",
        title: t("developer", { defaultValue: "Developer" }),
        pages: developer,
      },
    ];
    return groups.filter((group) => group.pages.length > 0);
  }, [
    t,
    space.name,
    spacesAlwaysShared,
    spaceBrandingAllowed,
    spaceAttributionConfigurable,
    isEmailLoginEnabled,
    isCalendarsEnabled,
    isConferencingEnabled,
    isEventTypesEnabled,
    isBillingEnabled,
    isApiEnabled,
    isWebhooksEnabled,
    isAdmin,
    isOwner,
    canDeleteSpace,
  ]);
};
