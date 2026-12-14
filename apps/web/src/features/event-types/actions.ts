"use server";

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

export const createEventTypeAction = authActionClient
  .metadata({ actionName: "create_event_type" })
  .inputSchema(eventTypeInputSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireEventTypesSpace(ctx.user);

    await createEventType({
      spaceId: space.id,
      hostId: ctx.user.id,
      input: parsedInput,
    });
  });

export const updateEventTypeAction = authActionClient
  .metadata({ actionName: "update_event_type" })
  .inputSchema(updateEventTypeInputSchema)
  .action(async ({ ctx, parsedInput: { id, ...input } }) => {
    const space = await requireEventTypesSpace(ctx.user);

    const updated = await updateEventType({ spaceId: space.id, id, input });

    if (!updated) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "Event type not found",
      });
    }
  });

export const deleteEventTypeAction = authActionClient
  .metadata({ actionName: "delete_event_type" })
  .inputSchema(z.object({ id: z.string() }))
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireEventTypesSpace(ctx.user);

    const deleted = await softDeleteEventType({
      spaceId: space.id,
      id: parsedInput.id,
    });

    if (!deleted) {
      throw new AppError({
        code: "NOT_FOUND",
        message: "Event type not found",
      });
    }
  });
