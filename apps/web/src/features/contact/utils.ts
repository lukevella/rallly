import { parsePeopleCsv } from "@/lib/csv";
import { contactEmailSchema, contactNameSchema } from "./schema";
import type { ContactImportReview } from "./types";

/**
 * Contacts are shared with everyone in the space. In a space where members
 * work independently that would show each member who the others schedule
 * with, so contacts are only offered where members already see each other's
 * content, or where there is only one member.
 */
export function canUseContacts(space: {
  shared: boolean;
  memberCount: number;
}) {
  return space.shared || space.memberCount <= 1;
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
