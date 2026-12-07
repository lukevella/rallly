import * as z from "zod";
import { CONTACTS_BULK_DELETE_MAX_IDS } from "./constants";

export const contactSources = [
  "manual",
  "import",
  "invite",
  "response",
] as const;

export const contactSourceSchema = z.enum(contactSources);

const contactSourceFilterValueSchema = z.enum(["all", "manual", "invite"]);

/**
 * The contacts list filter. Offers only the sources the app creates today;
 * import and response join it when they ship. A repeated or unknown value
 * falls back to all.
 */
export const contactSourceFilterSchema = z
  .preprocess(
    (source) => (Array.isArray(source) ? source[0] : source),
    contactSourceFilterValueSchema,
  )
  .catch("all");

export type ContactSourceFilter = z.infer<typeof contactSourceFilterSchema>;

export const CONTACT_NAME_MAX_LENGTH = 100;

// Normalized before validation so "  Jessie@Example.com " matches the citext
// unique index the same way the stored row does.
export const contactEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

// A form sends "" for a blank name; a contact without one is stored as null.
export const contactNameSchema = z
  .string()
  .trim()
  .max(CONTACT_NAME_MAX_LENGTH)
  .transform((name) => (name === "" ? null : name))
  .nullable();

export const createContactSchema = z.object({
  email: contactEmailSchema,
  name: contactNameSchema,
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

/** The space whose list was on screen when the delete was confirmed. */
const confirmedSpaceIdSchema = z.string().min(1);

/**
 * Either ticked contacts, or everything matching the list's search and filter
 * except the ones unticked. Unlike the list's own params nothing here falls
 * back: a filter that can't be read must fail, not widen to every contact.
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
    source: contactSourceFilterValueSchema,
    /** When the list was read; contacts added or edited since are kept. */
    asOf: z.date(),
    /** The number the confirmation showed; never delete more than this. */
    confirmedCount: z.number().int().min(1),
  }),
]);

export type DeleteContactsInput = z.infer<typeof deleteContactsSchema>;
