import * as z from "zod";
import {
  CONTACTS_BULK_DELETE_MAX_IDS,
  CONTACTS_IMPORT_MAX_ROWS,
} from "./constants";

export const CONTACT_NAME_MAX_LENGTH = 100;

// Normalized before validation so "  Jessie@Example.com " matches the citext
// unique index the same way the stored row does.
export const contactEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

export const contactNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(CONTACT_NAME_MAX_LENGTH);

export const createContactSchema = z.object({
  email: contactEmailSchema,
  name: contactNameSchema,
});

/** The space whose page was on screen when the action was confirmed. */
export const confirmedSpaceIdSchema = z.string().min(1);

/** Adds a contact, to a group as well when one is given. */
export const addContactSchema = createContactSchema.extend({
  spaceId: confirmedSpaceIdSchema,
  groupId: z.string().min(1).optional(),
});

export const importContactsSchema = z.object({
  /** The space whose contacts page the file was reviewed on. */
  spaceId: confirmedSpaceIdSchema,
  contacts: z.array(createContactSchema).min(1).max(CONTACTS_IMPORT_MAX_ROWS),
  /** A group everyone in the file joins. */
  groupId: z.string().min(1).optional(),
});

export const updateContactSchema = z.object({
  id: z.string().min(1),
  email: contactEmailSchema,
  name: contactNameSchema,
});

export const deleteContactSchema = z.object({
  id: z.string().min(1),
});

const contactIdsSchema = z
  .array(z.string().min(1))
  .max(CONTACTS_BULK_DELETE_MAX_IDS);

const tickedContactsSchema = z.object({
  mode: z.literal("some"),
  ids: contactIdsSchema.min(1),
});

const matchingContactsSchema = z.object({
  mode: z.literal("all"),
  excludedIds: contactIdsSchema,
  query: z.string().min(1).optional(),
  /** Never empty: no groups at all would match no one. */
  groupIds: z.array(z.string().min(1)).min(1).max(500).optional(),
  /** When the list was read; contacts added or edited since are left out. */
  asOf: z.date(),
  /** Whether the list covered every member's contacts, or only their own. */
  shared: z.boolean(),
});

/**
 * Either ticked contacts, or everything matching the list's search and groups
 * except the ones unticked. Unlike the list's own params nothing here falls
 * back: a filter that can't be read must fail, not widen to every contact.
 */
export const contactSelectionSchema = z.discriminatedUnion("mode", [
  tickedContactsSchema,
  matchingContactsSchema,
]);

export type ContactSelection = z.infer<typeof contactSelectionSchema>;

export const deleteContactsSchema = z.discriminatedUnion("mode", [
  tickedContactsSchema.extend({ spaceId: confirmedSpaceIdSchema }),
  matchingContactsSchema.extend({
    spaceId: confirmedSpaceIdSchema,
    /** The number the confirmation showed; never delete more than this. */
    confirmedCount: z.number().int().min(1),
  }),
]);

export type DeleteContactsInput = z.infer<typeof deleteContactsSchema>;
