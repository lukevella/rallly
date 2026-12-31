import { parsePeopleCsv } from "@/lib/csv";
import { contactEmailSchema, contactNameSchema } from "./schema";
import type { ContactImportReview, ContactScope } from "./types";

/**
 * Restricts contacts or contact groups to a scope. Spread it into a where
 * clause; it only ever uses the keys below, so it can't be overridden by
 * accident by a search's `OR`.
 */
export function contactScopeWhere({
  spaceId,
  createdBy,
  spaceOwnerId,
}: ContactScope) {
  if (createdBy === undefined) {
    return { spaceId };
  }
  return {
    spaceId,
    AND: [
      createdBy === spaceOwnerId
        ? { OR: [{ createdById: createdBy }, { createdById: null }] }
        : { createdById: createdBy },
    ],
  };
}

/**
 * Splits the rows of a CSV file into contacts that can be saved and rows that
 * can't, so the person importing sees what is wrong before anything is
 * saved. Names are required; an address that appears twice is kept once.
 */
export function reviewContactsCsv(text: string): ContactImportReview {
  const review: ContactImportReview = { contacts: [], flagged: [] };
  const seen = new Set<string>();

  for (const row of parsePeopleCsv(text, {
    isEmail: (value) => contactEmailSchema.safeParse(value).success,
  })) {
    const email = contactEmailSchema.safeParse(row.email);
    const name = contactNameSchema.safeParse(row.name);
    if (!email.success) {
      review.flagged.push({ ...row, problem: "invalidEmail" });
    } else if (!name.success) {
      review.flagged.push({
        ...row,
        problem: row.name ? "nameTooLong" : "missingName",
      });
    } else if (seen.has(email.data)) {
      review.flagged.push({ ...row, problem: "duplicate" });
    } else {
      seen.add(email.data);
      review.contacts.push({ email: email.data, name: name.data });
    }
  }

  return review;
}

/**
 * Who a new contact or group belongs to: the member, or in a shared space
 * nobody.
 */
export function creatorInScope({ createdBy }: ContactScope) {
  return createdBy ?? null;
}
