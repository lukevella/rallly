import { Badge } from "@rallly/ui/badge";
import { CardTitle } from "@rallly/ui/card";
import {
  ArmchairIcon,
  CalendarRangeIcon,
  ClockIcon,
  Link2Icon,
  MapPinIcon,
} from "lucide-react";
import {
  EmptyState,
  EmptyStateDescription,
  EmptyStateFooter,
  EmptyStateIcon,
  EmptyStateTitle,
} from "@/components/empty-state";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import { RandomGradientBar } from "@/components/random-gradient-bar";
import type { Assignee } from "@/features/space/member/components/assign-member-dialog";
import { UnassignedAvatar } from "@/features/space/member/components/unassigned-avatar";
import { Trans } from "@/i18n/client";
import { Duration } from "@/lib/datetime/duration";
import type { EventTypeDTO } from "../types";
import { CreateEventTypeButton } from "./create-event-type-button";
import { EventTypeActions } from "./event-type-actions";

export function EventTypesEmptyState() {
  return (
    <EmptyState className="p-8">
      <EmptyStateIcon>
        <CalendarRangeIcon />
      </EmptyStateIcon>
      <EmptyStateTitle>
        <Trans i18nKey="eventTypesEmptyTitle" defaults="No event types yet" />
      </EmptyStateTitle>
      <EmptyStateDescription>
        <Trans
          i18nKey="eventTypesEmptyDescription"
          defaults="Create reusable event types that people can book with you."
        />
      </EmptyStateDescription>
      <EmptyStateFooter>
        <CreateEventTypeButton />
      </EmptyStateFooter>
    </EmptyState>
  );
}

export function EventTypesList({
  eventTypes,
  members,
}: {
  eventTypes: EventTypeDTO[];
  /** Who can take over an event type nobody is assigned to. */
  members: Assignee[];
}) {
  return (
    <div className="@container">
      <div className="grid @md:grid-cols-2 grid-cols-1 gap-4">
        {eventTypes.map((eventType) => (
          <EventTypeCard
            key={eventType.id}
            eventType={eventType}
            members={members}
          />
        ))}
      </div>
    </div>
  );
}

function EventTypeCard({
  eventType,
  members,
}: {
  eventType: EventTypeDTO;
  members: Assignee[];
}) {
  const { name, duration, capacity, host, location } = eventType;
  const locationLabel =
    location?.type === "in_person"
      ? location.address
      : (location?.text ?? location?.url);
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-card-border bg-card">
      <RandomGradientBar />
      <div className="p-3">
        <div className="flex items-start justify-between gap-2">
          {host ? (
            <OptimizedAvatarImage
              size="md"
              src={host.image ?? undefined}
              name={host.name}
            />
          ) : (
            <UnassignedAvatar />
          )}
          <div className="ml-auto">
            <EventTypeActions eventType={eventType} members={members} />
          </div>
        </div>
        <p className="mt-2 font-medium text-muted-foreground text-sm">
          {host ? (
            host.name
          ) : (
            <Trans i18nKey="unassigned" defaults="Unassigned" />
          )}
        </p>
        <CardTitle className="mt-2 truncate">{name}</CardTitle>
      </div>
      <div className="mt-auto p-3">
        <div className="flex flex-wrap gap-1">
          <Badge>
            <ClockIcon className="mr-1 -ml-0.5 size-4" />
            <Duration minutes={duration} />
          </Badge>
          {capacity !== null ? (
            <Badge>
              <ArmchairIcon className="mr-1 -ml-0.5 size-4" />
              <span>{capacity}</span>
            </Badge>
          ) : null}
          {location && locationLabel ? (
            <Badge>
              {location.type === "in_person" ? (
                <MapPinIcon className="mr-1 -ml-0.5 size-4" />
              ) : (
                <Link2Icon className="mr-1 -ml-0.5 size-4" />
              )}
              <span className="truncate">{locationLabel}</span>
            </Badge>
          ) : null}
        </div>
      </div>
    </div>
  );
}
