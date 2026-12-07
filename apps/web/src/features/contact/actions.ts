"use server";

import { refresh } from "next/cache";
import { getActiveSpaceForUser } from "@/features/space/data";
import { AppError } from "@/lib/errors/app-error";
import { isFeatureEnabled } from "@/lib/feature-flags/server";
import { track } from "@/lib/posthog";
import { authActionClient } from "@/lib/safe-action/server";
import {
  createContact,
  deleteContact,
  deleteContacts,
  updateContact,
} from "./mutations";
import {
  createContactSchema,
  deleteContactSchema,
  deleteContactsSchema,
  updateContactSchema,
} from "./schema";
import { canUseContacts } from "./utils";

// The UI never offers these actions where contacts aren't available, so a
// failed gate is unexpected here — throw for the global error handler.
async function requireContactsSpace(user: { id: string }) {
  const space = await getActiveSpaceForUser(user.id);

  if (!space) {
    throw new AppError({ code: "NOT_FOUND", message: "Space not found" });
  }

  if (!isFeatureEnabled("contacts") || !canUseContacts(space)) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "Contacts are not available in this space",
    });
  }

  return space;
}

export const createContactAction = authActionClient
  .metadata({ actionName: "create_contact" })
  .inputSchema(createContactSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireContactsSpace(ctx.user);

    const result = await createContact({
      spaceId: space.id,
      email: parsedInput.email,
      name: parsedInput.name,
      source: "manual",
      createdById: ctx.user.id,
    });

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:contact_create",
        properties: { source: "manual" },
        groups: { space: space.id },
      });
      refresh();
    }

    return result;
  });

export const updateContactAction = authActionClient
  .metadata({ actionName: "update_contact" })
  .inputSchema(updateContactSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireContactsSpace(ctx.user);

    const result = await updateContact({
      spaceId: space.id,
      id: parsedInput.id,
      email: parsedInput.email,
      name: parsedInput.name,
    });

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:contact_update",
        groups: { space: space.id },
      });
      refresh();
    }

    return result;
  });

export const deleteContactAction = authActionClient
  .metadata({ actionName: "delete_contact" })
  .inputSchema(deleteContactSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireContactsSpace(ctx.user);

    const result = await deleteContact({
      spaceId: space.id,
      id: parsedInput.id,
    });

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:contact_delete",
        groups: { space: space.id },
      });
    }

    // A contact someone else already deleted is gone either way.
    refresh();

    return result;
  });

export const deleteContactsAction = authActionClient
  .metadata({ actionName: "delete_contacts" })
  .inputSchema(deleteContactsSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireContactsSpace(ctx.user);

    const { count } = await deleteContacts({
      spaceId: space.id,
      selection: parsedInput,
    });

    track(ctx.user, {
      event: "contacts:contacts_bulk_delete",
      properties: {
        count,
        mode: parsedInput.mode,
        ...(parsedInput.mode === "all" ? { source: parsedInput.source } : {}),
      },
      groups: { space: space.id },
    });

    refresh();

    return { count };
  });
