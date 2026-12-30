import { describe, expect, it } from "vitest";
import {
  CONTACT_NAME_MAX_LENGTH,
  contactEmailSchema,
  contactNameSchema,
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

  it.each(["", "   ", null])("rejects %j", (name) => {
    expect(contactNameSchema.safeParse(name).success).toBe(false);
  });

  it("rejects a name over the limit", () => {
    const name = "a".repeat(CONTACT_NAME_MAX_LENGTH + 1);
    expect(contactNameSchema.safeParse(name).success).toBe(false);
  });
});

describe("deleteContactsSchema", () => {
  const all = {
    mode: "all",
    spaceId: "space-1",
    confirmedCount: 3,
    excludedIds: [],
    asOf: new Date("2026-12-07T12:00:00Z"),
    shared: false,
  };
  const some = { mode: "some", spaceId: "space-1" };
  const ids = (count: number) =>
    Array.from({ length: count }, (_, i) => `contact-${i}`);

  it.each([
    { name: "ticked contacts", input: { ...some, ids: ids(1000) } },
    { name: "every contact", input: all },
    {
      name: "everything matching a search, minus some",
      input: { ...all, query: "smith", excludedIds: ids(2) },
    },
  ])("accepts $name", ({ input }) => {
    expect(deleteContactsSchema.safeParse(input).success).toBe(true);
  });

  // An unreadable search must never widen to "delete everything".
  it.each([
    { name: "no contacts", input: { ...some, ids: [] } },
    { name: "too many contacts", input: { ...some, ids: ids(1001) } },
    { name: "a blank search", input: { ...all, query: "" } },
    { name: "no sharing state", input: { ...all, shared: undefined } },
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
