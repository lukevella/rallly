"use server";

import { Effect } from "effect";
import { refresh } from "next/cache";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { track } from "@/lib/posthog";
import { authActionClient } from "@/lib/safe-action/server";
import { getContactsSpaceForUser } from "../data";
import {
  addContactsToGroup,
  createContactGroup,
  deleteContactGroup,
  removeContactsFromGroup,
  renameContactGroup,
} from "./mutations";
import {
  contactGroupMembersSchema,
  createContactGroupSchema,
  deleteContactGroupSchema,
  renameContactGroupSchema,
} from "./schema";

// The user left the space after the action read it.
const notMember = () =>
  Effect.fail(new AppError({ code: "NOT_FOUND", message: "Space not found" }));

// Refusals are outcomes the dialogs explain, so they stay values.
const refuse =
  <const Reason extends string>(reason: Reason) =>
  () =>
    Effect.succeed({ ok: false, reason } as const);

export const createContactGroupAction = authActionClient
  .metadata({ actionName: "create_contact_group" })
  .inputSchema(createContactGroupSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

    // The active space is shared by every tab, so it can change under a page
    // that is still on screen.
    if (parsedInput.spaceId !== space.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const result = await runEffect(
      createContactGroup({
        spaceId: space.id,
        userId: ctx.user.id,
        name: parsedInput.name,
        selection: parsedInput.selection,
      }).pipe(
        Effect.map((created) => ({ ok: true, ...created }) as const),
        Effect.catchTags({
          NotSpaceMemberError: notMember,
          ContactGroupFullError: refuse("group_full"),
          ContactGroupNameTakenError: refuse("name_taken"),
        }),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:group_create",
        properties: { contact_count: result.count },
        groups: { space: space.id },
      });
    }
    // A refusal means the page is out of date, so it refreshes too.
    refresh();

    return result;
  });

export const renameContactGroupAction = authActionClient
  .metadata({ actionName: "rename_contact_group" })
  .inputSchema(renameContactGroupSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

    if (parsedInput.spaceId !== space.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const result = await runEffect(
      renameContactGroup({
        spaceId: space.id,
        userId: ctx.user.id,
        id: parsedInput.id,
        name: parsedInput.name,
      }).pipe(
        Effect.as({ ok: true } as const),
        Effect.catchTags({
          NotSpaceMemberError: notMember,
          ContactGroupNotFoundError: refuse("not_found"),
          ContactGroupNameTakenError: refuse("name_taken"),
        }),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:group_rename",
        groups: { space: space.id },
      });
    }

    if (result.ok || result.reason === "not_found") {
      refresh();
    }

    return result;
  });

export const deleteContactGroupAction = authActionClient
  .metadata({ actionName: "delete_contact_group" })
  .inputSchema(deleteContactGroupSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

    if (parsedInput.spaceId !== space.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const result = await runEffect(
      deleteContactGroup({
        spaceId: space.id,
        userId: ctx.user.id,
        id: parsedInput.id,
      }).pipe(
        Effect.as({ ok: true } as const),
        Effect.catchTags({
          NotSpaceMemberError: notMember,
          ContactGroupNotFoundError: refuse("not_found"),
        }),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:group_delete",
        groups: { space: space.id },
      });
    }

    // A group someone else already deleted is gone either way.
    refresh();

    return result;
  });

export const addContactsToGroupAction = authActionClient
  .metadata({ actionName: "add_contacts_to_group" })
  .inputSchema(contactGroupMembersSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

    if (parsedInput.spaceId !== space.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const result = await runEffect(
      addContactsToGroup({
        spaceId: space.id,
        userId: ctx.user.id,
        groupId: parsedInput.groupId,
        selection: parsedInput.selection,
      }).pipe(
        Effect.map(({ count }) => ({ ok: true, count }) as const),
        Effect.catchTags({
          NotSpaceMemberError: notMember,
          ContactGroupNotFoundError: refuse("not_found"),
          ContactGroupFullError: refuse("group_full"),
        }),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:group_contacts_add",
        properties: { count: result.count, mode: parsedInput.selection.mode },
        groups: { space: space.id },
      });
    }
    refresh();

    return result;
  });

export const removeContactsFromGroupAction = authActionClient
  .metadata({ actionName: "remove_contacts_from_group" })
  .inputSchema(contactGroupMembersSchema)
  .action(async ({ ctx, parsedInput }) => {
    const space = await getContactsSpaceForUser(ctx.user.id);

    if (parsedInput.spaceId !== space.id) {
      refresh();
      return { ok: false, reason: "space_changed" } as const;
    }

    const result = await runEffect(
      removeContactsFromGroup({
        spaceId: space.id,
        userId: ctx.user.id,
        groupId: parsedInput.groupId,
        selection: parsedInput.selection,
      }).pipe(
        Effect.map(({ count }) => ({ ok: true, count }) as const),
        Effect.catchTag("NotSpaceMemberError", notMember),
      ),
    );

    track(ctx.user, {
      event: "contacts:group_contacts_remove",
      properties: { count: result.count, mode: parsedInput.selection.mode },
      groups: { space: space.id },
    });
    refresh();

    return result;
  });
