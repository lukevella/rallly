import type { AuthorizedSpaceId, SpaceContentScope } from "@/lib/tenant-scope";

/**
 * Whose contacts and groups a read or write reaches. Rows without a creator
 * are the space owner's, so the scope names the owner.
 */
export type ContactScope = SpaceContentScope & { spaceOwnerId: string };

/** The member whose contacts a write is to; what they create is theirs. */
export type ContactMember = { spaceId: AuthorizedSpaceId; userId: string };

/** How a contact came to exist. */
export type ContactSource = "manual" | "import" | "response" | "api";

export type ContactDTO = {
  id: string;
  email: string;
  name: string;
};

export type ContactListItem = ContactDTO & {
  groups: { id: string; name: string }[];
};

export type ContactImportProblem =
  | "missingName"
  | "nameTooLong"
  | "invalidEmail"
  | "duplicate";

export type ContactImportReview = {
  /** Valid and normalized, one per address. */
  contacts: { email: string; name: string }[];
  /** As written in the file. */
  flagged: { email: string; name: string; problem: ContactImportProblem }[];
};
