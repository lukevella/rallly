/** How a contact came to exist. */
export type ContactSource = "manual" | "import";

export type ContactDTO = {
  id: string;
  email: string;
  name: string;
};
