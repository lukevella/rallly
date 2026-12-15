"use server";

import { refresh } from "next/cache";
import { getParticipant, hasPollAdminAccess } from "@/features/poll/data";
import { getActiveSpaceForUser } from "@/features/space/data";
import { AppError } from "@/lib/errors/app-error";
import { track } from "@/lib/posthog";
import { authActionClient } from "@/lib/safe-action/server";
import { getContactsSpaceForUser } from "./data";
import {
  createContact,
  deleteContact,
  deleteContacts,
  importContacts,
  updateContact,
} from "./mutations";
import {
  addContactSchema,
  addParticipantToContactsSchema,
  CONTACT_NAME_MAX_LENGTH,
  contactEmailSchema,
  deleteContactSchema,
  deleteContactsSchema,
  importContactsSchema,
  updateContactSchema,
} from "./schema";

export const createContactAction = authActionClient
  .metadata({ actionName: "create_contact" })
  .inputSchema(addContactSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

    const result = await createContact({
      spaceId: space.id,
      email: parsedInput.email,
      name: parsedInput.name,
      source: "manual",
      createdById: ctx.user.id,
      groupId: parsedInput.groupId,
    });

    if (result.ok) {
      if (result.created) {
        track(ctx.user, {
          event: "contacts:contact_create",
          properties: { source: "manual", in_group: !!parsedInput.groupId },
          groups: { space: space.id },
        });
      }
      refresh();
    }

    return result;
  });

/**
 * Saves someone who responded to a poll. The name and address are read from
 * the response rather than taken from the caller.
 */
export const addParticipantToContactsAction = authActionClient
  .metadata({ actionName: "add_participant_to_contacts" })
  .inputSchema(addParticipantToContactsSchema)
  .action(async ({ ctx, parsedInput }) => {
    const [activeSpace, participant] = await Promise.all([
      getActiveSpaceForUser(ctx.user.id),
      getParticipant({ participantId: parsedInput.participantId }),
    ]);

    if (
      !participant ||
      !(await hasPollAdminAccess(participant.pollId, ctx.user.id))
    ) {
      refresh();
      return { ok: false, reason: "not_found" } as const;
    }

    // The active space is shared by every tab, so it can change while the
    // poll is open; its participants must not land in the other space. Checked
    // before the gate below, which throws if that space can't use contacts.
    if (participant.poll.spaceId !== activeSpace?.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const space = await getContactsSpaceForUser(ctx.user.id);

    const email = contactEmailSchema.safeParse(participant.email);
    if (!email.success) {
      throw new AppError({
        code: "FORBIDDEN",
        message: "Participant has no usable email address",
      });
    }

    const result = await createContact({
      spaceId: space.id,
      email: email.data,
      // Responses older than the limit on names can have a longer one.
      name: participant.name.trim().slice(0, CONTACT_NAME_MAX_LENGTH),
      source: "response",
      createdById: ctx.user.id,
    });

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:contact_create",
        properties: { source: "response", in_group: false },
        groups: { space: space.id, poll: participant.pollId },
      });
      refresh();
    }

    return result;
  });

export const importContactsAction = authActionClient
  .metadata({ actionName: "import_contacts" })
  .inputSchema(importContactsSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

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
      groupId: parsedInput.groupId,
    });

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:contacts_import",
        properties: {
          created: result.created,
          skipped: result.skipped,
          in_group: !!parsedInput.groupId,
        },
        groups: { space: space.id },
      });
    }
    refresh();

    return result;
  });

export const updateContactAction = authActionClient
  .metadata({ actionName: "update_contact" })
  .inputSchema(updateContactSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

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
    const space = await getContactsSpaceForUser(ctx.user.id);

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
    const space = await getContactsSpaceForUser(ctx.user.id);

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
