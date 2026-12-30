"use server";

import { Effect } from "effect";
import { refresh } from "next/cache";
import { runEffect } from "@/lib/effect/run";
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
  deleteContactSchema,
  deleteContactsSchema,
  importContactsSchema,
  updateContactSchema,
} from "./schema";

// The user left the space after the action read it.
const notMember = () =>
  Effect.fail(new AppError({ code: "NOT_FOUND", message: "Space not found" }));

// Refusals are outcomes the dialogs explain, so they stay values.
const refuse =
  <const Reason extends string>(reason: Reason) =>
  () =>
    Effect.succeed({ ok: false, reason } as const);

export const createContactAction = authActionClient
  .metadata({ actionName: "create_contact" })
  .inputSchema(addContactSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

    // The active space is shared by every tab, so it can change while the form
    // is open; the contact must not land in the other space.
    if (parsedInput.spaceId !== space.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const result = await runEffect(
      createContact({
        spaceId: space.id,
        userId: ctx.user.id,
        email: parsedInput.email,
        name: parsedInput.name,
        source: "manual",
        groupId: parsedInput.groupId,
      }).pipe(
        Effect.map((created) => ({ ok: true, ...created }) as const),
        Effect.catchTags({
          NotSpaceMemberError: notMember,
          ContactEmailTakenError: refuse("email_taken"),
          ContactGroupNotFoundError: refuse("group_not_found"),
          ContactGroupFullError: refuse("group_full"),
        }),
      ),
    );

    if (result.ok) {
      if (result.created) {
        track(ctx.user, {
          event: "contacts:contact_create",
          properties: { source: "manual", in_group: !!parsedInput.groupId },
          groups: { space: space.id },
        });
      }
    }
    // A refusal means the page is out of date, so it refreshes too.
    refresh();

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

    const result = await runEffect(
      importContacts({
        spaceId: space.id,
        userId: ctx.user.id,
        contacts: parsedInput.contacts,
        groupId: parsedInput.groupId,
      }).pipe(
        Effect.map((imported) => ({ ok: true, ...imported }) as const),
        Effect.catchTags({
          NotSpaceMemberError: notMember,
          ContactGroupNotFoundError: refuse("group_not_found"),
          ContactGroupFullError: refuse("group_full"),
        }),
      ),
    );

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

    const result = await runEffect(
      updateContact({
        spaceId: space.id,
        userId: ctx.user.id,
        id: parsedInput.id,
        email: parsedInput.email,
        name: parsedInput.name,
      }).pipe(
        Effect.as({ ok: true } as const),
        Effect.catchTags({
          NotSpaceMemberError: notMember,
          ContactNotFoundError: refuse("not_found"),
          ContactEmailTakenError: refuse("email_taken"),
        }),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:contact_update",
        groups: { space: space.id },
      });
    }
    // A refusal means the page is out of date, so it refreshes too.
    refresh();

    return result;
  });

export const deleteContactAction = authActionClient
  .metadata({ actionName: "delete_contact" })
  .inputSchema(deleteContactSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

    const result = await runEffect(
      deleteContact({
        spaceId: space.id,
        userId: ctx.user.id,
        id: parsedInput.id,
      }).pipe(
        Effect.as({ ok: true } as const),
        Effect.catchTags({
          NotSpaceMemberError: notMember,
          ContactNotFoundError: refuse("not_found"),
        }),
      ),
    );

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

    const result = await runEffect(
      deleteContacts({
        spaceId: space.id,
        userId: ctx.user.id,
        selection: parsedInput,
      }).pipe(
        Effect.map(({ count }) => ({ ok: true, count }) as const),
        Effect.catchTag("NotSpaceMemberError", notMember),
        Effect.catchTag("ContactsCountChangedError", ({ count }) =>
          Effect.succeed({
            ok: false,
            reason: "count_changed",
            count,
          } as const),
        ),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:contacts_bulk_delete",
        properties: { count: result.count, mode: parsedInput.mode },
        groups: { space: space.id },
      });
    }
    // A refusal means the page is out of date, so it refreshes too.
    refresh();

    return result;
  });
