import { describe, expect, it } from "vitest";
import {
  CONTACT_GROUP_NAME_MAX_LENGTH,
  contactGroupMembersSchema,
  contactGroupNameSchema,
} from "./schema";

describe("contactGroupNameSchema", () => {
  it("trims the name", () => {
    expect(contactGroupNameSchema.parse("  Committee ")).toBe("Committee");
  });

  it.each([
    "",
    "   ",
    "a".repeat(CONTACT_GROUP_NAME_MAX_LENGTH + 1),
  ])("rejects %j", (name) => {
    expect(contactGroupNameSchema.safeParse(name).success).toBe(false);
  });
});

describe("contactGroupMembersSchema", () => {
  const input = { spaceId: "space", groupId: "group" };

  it.each([
    { mode: "some", ids: [] },
    // A filter that can't be read must not widen to every contact.
    {
      mode: "all",
      excludedIds: [],
      asOf: new Date(),
      shared: false,
      query: "",
    },
    {
      mode: "all",
      excludedIds: [],
      asOf: new Date(),
      shared: false,
      groupIds: [],
    },
    {
      mode: "all",
      excludedIds: [],
      asOf: new Date(),
      shared: false,
      groupIds: [""],
    },
    { mode: "all", excludedIds: [] },
  ])("rejects the selection %j", (selection) => {
    expect(
      contactGroupMembersSchema.safeParse({ ...input, selection }).success,
    ).toBe(false);
  });
});
