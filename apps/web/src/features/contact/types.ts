import type * as z from "zod";
import type { contactSourceSchema } from "./schema";

export type ContactSource = z.infer<typeof contactSourceSchema>;

export type ContactDTO = {
  id: string;
  email: string;
  name: string | null;
  source: ContactSource;
  createdAt: Date;
};
