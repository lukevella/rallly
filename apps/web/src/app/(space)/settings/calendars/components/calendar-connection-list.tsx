"use client";

import { Alert, AlertAction, AlertDescription } from "@rallly/ui/alert";
import { Button } from "@rallly/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rallly/ui/dropdown-menu";
import { toast } from "@rallly/ui/sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { MoreVerticalIcon, RefreshCcwIcon, UnplugIcon } from "lucide-react";
import { StackedList, StackedListItem } from "@/components/stacked-list";
import {
  disconnectCalendarAction,
  syncCalendarAction,
} from "@/features/calendars/actions";
import { connectToCalendar } from "@/features/calendars/client";
import { CalendarProviderIcon } from "@/features/calendars/components/calendar-provider-icon";
import { Trans, useTranslation } from "@/i18n/client";
import { useSafeAction } from "@/lib/safe-action/client";

type Connection = {
  id: string;
  displayName: string | null;
  email: string;
  provider: string;
  integrationId: string;
  needsReconnect: boolean;
  needsEventAccess: boolean;
};

export function CalendarConnectionList({
  connections,
}: {
  connections: Connection[];
}) {
  return (
    <StackedList variant="plain">
      {connections.map((connection) => (
        <StackedListItem
          key={connection.id}
          className="flex-col items-stretch gap-y-4"
        >
          <CalendarConnection connection={connection} />
        </StackedListItem>
      ))}
    </StackedList>
  );
}

function CalendarConnection({ connection }: { connection: Connection }) {
  const { t } = useTranslation();
  const disconnectCalendar = useSafeAction(disconnectCalendarAction);
  const syncCalendar = useSafeAction(syncCalendarAction);

  return (
    <>
      <div className="flex items-center gap-x-4">
        <span className="shrink-0">
          <CalendarProviderIcon provider={connection.provider} size={32} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-sm">
            {connection.displayName}
          </p>
          <p className="truncate text-muted-foreground text-sm">
            {connection.email}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={t("syncCalendar", {
                    defaultValue: "Sync calendar",
                  })}
                  loading={syncCalendar.isPending}
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    toast.promise(
                      syncCalendar.executeOrThrow({ id: connection.id }),
                      {
                        loading: t("syncCalendarLoading", {
                          defaultValue: "Syncing calendar…",
                        }),
                        success: t("syncCalendarSuccess", {
                          defaultValue: "Calendar synced",
                        }),
                      },
                    );
                  }}
                >
                  <RefreshCcwIcon className="text-muted-foreground" />
                </Button>
              }
            />
            <TooltipContent>
              <Trans i18nKey="syncCalendar" defaults="Sync calendar" />
            </TooltipContent>
          </Tooltip>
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
                variant="destructive"
                disabled={disconnectCalendar.isPending}
                onClick={() => {
                  toast.promise(
                    disconnectCalendar.executeOrThrow({ id: connection.id }),
                    {
                      loading: t("disconnectingCalendar", {
                        defaultValue: "Disconnecting calendar...",
                      }),
                      success: t("calendarDisconnectedSuccess", {
                        defaultValue: "Calendar disconnected successfully",
                      }),
                    },
                  );
                }}
              >
                <UnplugIcon />
                <Trans
                  i18nKey="disconnectCalendar"
                  defaults="Disconnect calendar"
                />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {connection.needsReconnect || connection.needsEventAccess ? (
        <Alert variant="warning">
          <AlertDescription>
            {connection.needsReconnect ? (
              <Trans
                i18nKey="calendarNeedsReconnect"
                defaults="This account is missing permissions that Rallly needs. Reconnect it to check it for conflicts."
              />
            ) : (
              <Trans
                i18nKey="calendarNeedsEventAccess"
                defaults="Rallly can't create events in this account. Reconnect it to add the polls you finalize to your calendar."
              />
            )}
          </AlertDescription>
          <AlertAction>
            <Button
              size="sm"
              onClick={() => connectToCalendar(connection.integrationId)}
            >
              <Trans i18nKey="reconnectCalendar" defaults="Reconnect" />
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
    </>
  );
}
