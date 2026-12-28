import * as z from "zod";

export const accountDeletionCodeSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
});
