"use client";

import { Button } from "@rallly/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { ListFilterIcon, UserIcon, UsersIcon, UserXIcon } from "lucide-react";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { UNASSIGNED_MEMBER } from "@/features/space/member/constants";
import { Trans, useTranslation } from "@/i18n/client";
import { PollStatusLabel } from "./poll-status-label";
import type { PollsStatusFilter } from "./polls-active-filters";

const statuses = ["open", "closed", "scheduled"] as const;

/**
 * The filters of the polls list. Members are left out where the space
 * restricts each member to their own polls.
 */
export function PollsFilterMenu({
  status,
  onStatusChange,
  member,
  onMemberChange,
  members,
  showUnassigned,
}: {
  status: PollsStatusFilter;
  onStatusChange: (status: PollsStatusFilter) => void;
  member?: string;
  onMemberChange: (member: string | undefined) => void;
  members?: { userId: string; name: string; image?: string }[];
  /** Offers the polls nobody is assigned to. */
  showUnassigned: boolean;
}) {
  const { t } = useTranslation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="icon"
            aria-label={t("pollsFilter", { defaultValue: "Filter" })}
          />
        }
      >
        <ListFilterIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Trans i18nKey="pollsFilterStatus" defaults="Status" />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={status}
              onValueChange={(value: PollsStatusFilter) =>
                onStatusChange(value)
              }
            >
              <DropdownMenuRadioItem value="all">
                <Trans i18nKey="pollsFilterStatusAll" defaults="All" />
              </DropdownMenuRadioItem>
              {statuses.map((value) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <PollStatusLabel status={value} />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {members || showUnassigned ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Trans i18nKey="pollsFilterCreatedBy" defaults="Created by" />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={member ?? "all"}
                onValueChange={(value: string) =>
                  onMemberChange(value === "all" ? undefined : value)
                }
              >
                <DropdownMenuRadioItem value="all">
                  {members ? (
                    <>
                      <UsersIcon />
                      <Trans i18nKey="allMembers" defaults="All" />
                    </>
                  ) : (
                    <>
                      <UserIcon />
                      <Trans i18nKey="pollsFilterCreatedByMe" defaults="Me" />
                    </>
                  )}
                </DropdownMenuRadioItem>
                {showUnassigned ? (
                  <DropdownMenuRadioItem value={UNASSIGNED_MEMBER}>
                    <UserXIcon />
                    <Trans i18nKey="unassigned" defaults="Unassigned" />
                  </DropdownMenuRadioItem>
                ) : null}
                {members?.map(({ userId, name, image }) => (
                  <DropdownMenuRadioItem key={userId} value={userId}>
                    <OptimizedAvatarImage size="sm" name={name} src={image} />
                    {name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
