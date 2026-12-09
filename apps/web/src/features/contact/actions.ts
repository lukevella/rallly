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
  importContacts,
  updateContact,
} from "./mutations";
import {
  createContactSchema,
  deleteContactSchema,
  deleteContactsSchema,
  importContactsSchema,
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

export const importContactsAction = authActionClient
  .metadata({ actionName: "import_contacts" })
  .inputSchema(importContactsSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await requireContactsSpace(ctx.user);

    // The active space is shared by every tab, so it can change while a file
    // is under review; its contacts must not land in the other space.
    if (parsedInput.spaceId !== space.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const result = await importContacts({
      spaceId: space.id,
      contacts: parsedInput.contacts,
      createdById: ctx.user.id,
    });

    track(ctx.user, {
      event: "contacts:contacts_import",
      properties: { created: result.created, skipped: result.skipped },
      groups: { space: space.id },
    });
    refresh();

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

    // The active space is shared by every tab, so it can change under a list
    // that is still on screen. "All" names no contacts, so without this it
    // would delete the other space's.
    if (parsedInput.spaceId !== space.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const result = await deleteContacts({
      spaceId: space.id,
      selection: parsedInput,
    });

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:contacts_bulk_delete",
        properties: { count: result.count, mode: parsedInput.mode },
        groups: { space: space.id },
      });
      refresh();
    }

    return result;
  });
