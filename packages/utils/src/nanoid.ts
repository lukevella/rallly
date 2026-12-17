import { customAlphabet } from "nanoid";

export const nanoid = customAlphabet(
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
  12,
);

export const randomid = customAlphabet(
  "0123456789abcdefghijklmnopqrstuvwxyz",
  12,
);

export const generateOtp = customAlphabet("0123456789", 6);

// Alphanumeric only: url safe with no linkifier edge cases. 32 chars is the
// floor documented on the token columns in the Prisma
// schema.
export const generateAccessToken = customAlphabet(
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
  32,
);
