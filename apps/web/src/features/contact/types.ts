import type { AuthorizedSpaceId, SpaceContentScope } from "@/lib/tenant-scope";

/**
 * Whose contacts and groups a read or write reaches. Rows without a creator
 * are everyone's in a shared space and the owner's in one that isn't, so the
 * scope names the owner.
 */
export type ContactScope = SpaceContentScope & { spaceOwnerId: string };

/** The member a write is by. What they create is theirs unless the space is shared. */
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
