"use client";

import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { CrownIcon, LayersIcon, MoreVerticalIcon } from "lucide-react";
import { useState } from "react";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { StackedList, StackedListItem } from "@/components/stacked-list";
import { useOpenSession } from "@/components/use-open-session";
import { leaveSpaceAction } from "@/features/space/actions";
import { SpaceIcon } from "@/features/space/components/space-icon";
import { SpaceRole } from "@/features/space/components/space-role";
import type { SpaceDTO } from "@/features/space/types";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";
import { LeaveSpaceDialog } from "./leave-space-dialog";

interface SpacesListProps {
  spaces: SpaceDTO[];
  currentUserId: string;
}

export function SpacesList({ spaces, currentUserId }: SpacesListProps) {
  const { t } = useTranslation();
  const leaveSpaceDialog = useDialog();
  const [selectedSpace, setSelectedSpace] = useState<SpaceDTO | null>(null);

  const leaveSpace = useSafeAction(leaveSpaceAction);
  const beginDialogSession = useOpenSession(leaveSpaceDialog.dialogProps.open);

  // Rejects when the action fails, so the dialog keeps what was typed.
  const leave = async (spaceId: string) => {
    const session = beginDialogSession();
    await leaveSpace.executeOrThrow({ spaceId });
    toast.success(
      t("leftSpaceSuccess", {
        defaultValue: "You have left the space",
      }),
    );
    if (session.isCurrent()) {
      leaveSpaceDialog.dismiss();
      setSelectedSpace(null);
    }
  };

  const handleLeaveSpace = (space: SpaceDTO) => {
    setSelectedSpace(space);
    leaveSpaceDialog.trigger();
  };

  if (spaces.length === 0) {
    return (
      <EmptyState>
        <EmptyStateIcon>
          <LayersIcon />
        </EmptyStateIcon>
        <EmptyStateTitle>
          <Trans i18nKey="noSpaces" defaults="No spaces found" />
        </EmptyStateTitle>
        <EmptyStateDescription>
          <Trans
            i18nKey="noSpacesDescription"
            defaults="You are not a member of any spaces yet"
          />
        </EmptyStateDescription>
      </EmptyState>
    );
  }

  return (
    <>
      <StackedList variant="plain">
        {spaces.map((space) => {
          const isOwner = space.ownerId === currentUserId;
          return (
            <StackedListItem key={space.id}>
              <div className="flex flex-1 items-center gap-4">
                <SpaceIcon src={space.image} size="lg" name={space.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate font-semibold text-sm">
                      {space.name}
                    </h3>
                    {isOwner && <CrownIcon className="size-4 text-amber-500" />}
                  </div>
                  <div className="text-muted-foreground text-sm">
                    <SpaceRole role={space.role} />
                  </div>
                </div>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      aria-label={t("moreOptions", {
                        defaultValue: "More options",
                      })}
                      variant="ghost"
                      size="icon"
                    />
                  }
                >
                  <MoreVerticalIcon className="text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    disabled={isOwner}
                    variant="destructive"
                    onClick={() => handleLeaveSpace(space)}
                  >
                    <Trans i18nKey="leaveSpace" defaults="Leave space" />
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </StackedListItem>
          );
        })}
      </StackedList>
      {selectedSpace && (
        <LeaveSpaceDialog
          {...leaveSpaceDialog.dialogProps}
          spaceName={selectedSpace.name}
          onConfirm={() => leave(selectedSpace.id)}
        />
      )}
    </>
  );
}
