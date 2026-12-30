"use client";

import { cn } from "@rallly/ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@rallly/ui/select";
import { UserIcon, UsersIcon, UserXIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import type React from "react";
import { startTransition, useOptimistic, useTransition } from "react";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { Trans } from "@/i18n/client";
import { UNASSIGNED_MEMBER } from "@/lib/tenant-scope";

interface MemberSelectorProps {
  // Left out where the viewer only sees their own content.
  members?: { userId: string; name: string; image?: string }[];
  // Offers the content nobody is assigned to.
  showUnassigned: boolean;
  className?: string;
  // Lets the page observe the navigation, e.g. to show a loading state.
  startTransition?: React.TransitionStartFunction;
}

export function MemberSelector({
  members,
  showUnassigned,
  className,
  startTransition: startNavigation = startTransition,
}: MemberSelectorProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startLocalTransition] = useTransition();

  const member = searchParams.get("member");
  // The page ignores a member it can't filter by, so don't show one as chosen.
  const isApplied =
    member === UNASSIGNED_MEMBER ? showUnassigned : members !== undefined;
  const [optimisticMember, setOptimisticMember] = useOptimistic(
    member && isApplied ? member : "all",
  );

  const handleMemberChange = (memberId: string) => {
    startLocalTransition(() => {
      startNavigation(() => {
        // Optimistically update the UI within the transition
        setOptimisticMember(memberId);

        const params = new URLSearchParams(searchParams);
        if (memberId === "all") {
          params.delete("member"); // Remove member param for "all"
        } else {
          params.set("member", memberId);
        }
        params.delete("page"); // Reset pagination when changing member
        router.push(`?${params.toString()}`);
      });
    });
  };

  const options = [
    {
      value: "all",
      label: (
        <div className="flex items-center gap-2">
          {members ? (
            <UsersIcon className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <UserIcon className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span>
            {members ? (
              <Trans i18nKey="allMembers" defaults="All" />
            ) : (
              <Trans i18nKey="createdByMe" defaults="Me" />
            )}
          </span>
        </div>
      ),
    },
    ...(showUnassigned
      ? [
          {
            value: UNASSIGNED_MEMBER,
            label: (
              <div className="flex items-center gap-2">
                <UserXIcon className="size-4 shrink-0 text-muted-foreground" />
                <span>
                  <Trans i18nKey="unassigned" defaults="Unassigned" />
                </span>
              </div>
            ),
          },
        ]
      : []),
    ...(members ?? []).map((member) => ({
      value: member.userId,
      label: (
        <div className="flex items-center gap-2">
          <OptimizedAvatarImage
            size="sm"
            name={member.name}
            src={member.image}
          />
          <span>{member.name}</span>
        </div>
      ),
    })),
  ];

  return (
    <Select
      items={options}
      value={optimisticMember}
      onValueChange={(memberId) => {
        if (memberId) {
          handleMemberChange(memberId);
        }
      }}
      disabled={isPending}
    >
      <SelectTrigger className={cn("min-w-48", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
