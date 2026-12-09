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
const confirmedSpaceIdSchema = z.string().min(1);

export const importContactsSchema = z.object({
  /** The space whose contacts page the file was reviewed on. */
  spaceId: confirmedSpaceIdSchema,
  contacts: z.array(createContactSchema).min(1).max(CONTACTS_IMPORT_MAX_ROWS),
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

/**
 * Either ticked contacts, or everything matching the list's search except the
 * ones unticked. Unlike the list's own params nothing here falls back: a
 * search that can't be read must fail, not widen to every contact.
 */
export const deleteContactsSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("some"),
    spaceId: confirmedSpaceIdSchema,
    ids: contactIdsSchema.min(1),
  }),
  z.object({
    mode: z.literal("all"),
    spaceId: confirmedSpaceIdSchema,
    excludedIds: contactIdsSchema,
    query: z.string().min(1).optional(),
    /** When the list was read; contacts added or edited since are kept. */
    asOf: z.date(),
    /** The number the confirmation showed; never delete more than this. */
    confirmedCount: z.number().int().min(1),
  }),
]);

export type DeleteContactsInput = z.infer<typeof deleteContactsSchema>;
