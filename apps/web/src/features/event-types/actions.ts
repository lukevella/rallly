"use server";

import { Effect } from "effect";
import { refresh } from "next/cache";
import * as z from "zod";
import { isEventTypesEnabled } from "@/features/event-types/constants";
import {
  createEventType,
  softDeleteEventType,
  updateEventType,
} from "@/features/event-types/mutations";
import {
  eventTypeInputSchema,
  updateEventTypeInputSchema,
} from "@/features/event-types/schema";
import { getActiveSpaceForUser } from "@/features/space/data";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { authActionClient } from "@/lib/safe-action/server";

// Any member of the active space may manage its event types; the UI only
// offers these actions where the feature is enabled.
async function requireEventTypesSpace(user: { id: string }) {
  if (!isEventTypesEnabled) {
    throw new AppError({
      code: "NOT_FOUND",
      message: "Event types are not enabled",
    });
  }

  const space = await getActiveSpaceForUser(user.id);

  if (!space) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "No active space found",
    });
  }

  return space;
}

// The list only shows the space's live event types, so a missing target is a
// stale page or a forged id: it goes to the safe-action error handler.
const notFound = () =>
  Effect.fail(
    new AppError({
      code: "NOT_FOUND",
      message: "Event type not found",
    }),
  );

export const createEventTypeAction = authActionClient
  .metadata({ actionName: "create_event_type" })
  .inputSchema(eventTypeInputSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireEventTypesSpace(ctx.user);

    await runEffect(
      createEventType({
        spaceId: space.id,
        hostId: ctx.user.id,
        input: parsedInput,
      }).pipe(
        Effect.catchTag("NotSpaceMemberError", () =>
          Effect.fail(
            new AppError({
              code: "FORBIDDEN",
              message: "You are not a member of this space",
            }),
          ),
        ),
      ),
    );

    refresh();
  });

export const updateEventTypeAction = authActionClient
  .metadata({ actionName: "update_event_type" })
  .inputSchema(updateEventTypeInputSchema)
  .action(async ({ ctx, parsedInput: { id, ...input } }) => {
    const space = await requireEventTypesSpace(ctx.user);

    await runEffect(
      updateEventType({ spaceId: space.id, id, input }).pipe(
        Effect.catchTag("EventTypeNotFoundError", notFound),
      ),
    );

    refresh();
  });

export const deleteEventTypeAction = authActionClient
  .metadata({ actionName: "delete_event_type" })
  .inputSchema(z.object({ id: z.string() }))
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireEventTypesSpace(ctx.user);

    await runEffect(
      softDeleteEventType({
        spaceId: space.id,
        id: parsedInput.id,
      }).pipe(Effect.catchTag("EventTypeNotFoundError", notFound)),
    );

    refresh();
  });
