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
