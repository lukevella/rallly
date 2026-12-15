import * as z from "zod";
import { confirmedSpaceIdSchema, contactSelectionSchema } from "../schema";

export const CONTACT_GROUP_NAME_MAX_LENGTH = 50;

export const contactGroupNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(CONTACT_GROUP_NAME_MAX_LENGTH);

export const contactGroupFormSchema = z.object({
  name: contactGroupNameSchema,
});

export const createContactGroupSchema = contactGroupFormSchema.extend({
  spaceId: confirmedSpaceIdSchema,
  /** Contacts the group starts with. */
  selection: contactSelectionSchema.optional(),
});

export const renameContactGroupSchema = contactGroupFormSchema.extend({
  spaceId: confirmedSpaceIdSchema,
  id: z.string().min(1),
});

export const deleteContactGroupSchema = z.object({
  spaceId: confirmedSpaceIdSchema,
  id: z.string().min(1),
});

/** Adds contacts to a group, or takes them out of it. */
export const contactGroupMembersSchema = z.object({
  spaceId: confirmedSpaceIdSchema,
  groupId: z.string().min(1),
  selection: contactSelectionSchema,
});
