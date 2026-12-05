import * as z from "zod";

export const contactSources = [
  "manual",
  "import",
  "invite",
  "response",
] as const;

export const contactSourceSchema = z.enum(contactSources);

/**
 * The contacts list filter. Offers only the sources the app creates today;
 * import and response join it when they ship. A repeated or unknown value
 * falls back to all.
 */
export const contactSourceFilterSchema = z
  .preprocess(
    (source) => (Array.isArray(source) ? source[0] : source),
    z.enum(["all", "manual", "invite"]),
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
