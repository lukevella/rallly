import { describe, expect, it } from "vitest";
import {
  CONTACT_NAME_MAX_LENGTH,
  contactEmailSchema,
  contactNameSchema,
  createContactSchema,
} from "./schema";

describe("contactEmailSchema", () => {
  it("trims and lowercases so the address matches the stored row", () => {
    expect(contactEmailSchema.parse("  Jessie.Smith@Example.COM ")).toBe(
      "jessie.smith@example.com",
    );
  });

  it.each([
    "",
    "   ",
    "jessie",
    "jessie@",
    "@example.com",
  ])("rejects %j", (email) => {
    expect(contactEmailSchema.safeParse(email).success).toBe(false);
  });

  it("rejects an address longer than 254 characters", () => {
    const email = `${"a".repeat(250)}@example.com`;
    expect(contactEmailSchema.safeParse(email).success).toBe(false);
  });
});

describe("contactNameSchema", () => {
  it("trims the name", () => {
    expect(contactNameSchema.parse("  Jessie Smith ")).toBe("Jessie Smith");
  });

  it.each(["", "   ", null])("stores %j as no name", (name) => {
    expect(contactNameSchema.parse(name)).toBeNull();
  });

  it("rejects a name over the limit", () => {
    const name = "a".repeat(CONTACT_NAME_MAX_LENGTH + 1);
    expect(contactNameSchema.safeParse(name).success).toBe(false);
  });
});

describe("createContactSchema", () => {
  it("accepts a contact with no name", () => {
    expect(
      createContactSchema.parse({ email: "jessie@example.com", name: "" }),
    ).toEqual({ email: "jessie@example.com", name: null });
  });
});
