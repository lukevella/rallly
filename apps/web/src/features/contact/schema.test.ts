import { describe, expect, it } from "vitest";
import {
  CONTACT_NAME_MAX_LENGTH,
  contactEmailSchema,
  contactNameSchema,
  contactSourceFilterSchema,
  createContactSchema,
  deleteContactsSchema,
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

describe("contactSourceFilterSchema", () => {
  it("accepts a source the list offers", () => {
    expect(contactSourceFilterSchema.parse("invite")).toBe("invite");
  });

  it("falls back to all for a missing, unknown or unoffered source", () => {
    expect(contactSourceFilterSchema.parse(undefined)).toBe("all");
    expect(contactSourceFilterSchema.parse("nope")).toBe("all");
    expect(contactSourceFilterSchema.parse("import")).toBe("all");
  });

  it("takes the first value of a repeated param", () => {
    expect(contactSourceFilterSchema.parse(["manual", "invite"])).toBe(
      "manual",
    );
  });
});

describe("deleteContactsSchema", () => {
  const all = {
    mode: "all",
    spaceId: "space-1",
    confirmedCount: 3,
    excludedIds: [],
    source: "invite",
    asOf: new Date("2026-12-07T12:00:00Z"),
  };
  const some = { mode: "some", spaceId: "space-1" };
  const ids = (count: number) =>
    Array.from({ length: count }, (_, i) => `contact-${i}`);

  it.each([
    { name: "ticked contacts", input: { ...some, ids: ids(1000) } },
    { name: "everything from a source", input: all },
    {
      name: "everything matching a search, minus some",
      input: { ...all, source: "all", query: "smith", excludedIds: ids(2) },
    },
  ])("accepts $name", ({ input }) => {
    expect(deleteContactsSchema.safeParse(input).success).toBe(true);
  });

  // An unreadable filter must never widen to "delete everything".
  it.each([
    { name: "no contacts", input: { ...some, ids: [] } },
    { name: "too many contacts", input: { ...some, ids: ids(1001) } },
    { name: "an unknown source", input: { ...all, source: "unknown" } },
    { name: "a missing source", input: { ...all, source: undefined } },
    { name: "a blank search", input: { ...all, query: "" } },
    { name: "no cutoff", input: { ...all, asOf: undefined } },
    {
      name: "no confirmed count",
      input: { ...all, confirmedCount: undefined },
    },
    { name: "no space", input: { ...all, spaceId: undefined } },
    {
      name: "ticked contacts with no space",
      input: { mode: "some", ids: ids(1) },
    },
  ])("rejects $name", ({ input }) => {
    expect(deleteContactsSchema.safeParse(input).success).toBe(false);
  });
});
