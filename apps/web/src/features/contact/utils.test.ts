import { describe, expect, it } from "vitest";
import { canUseContacts, reviewContactsCsv } from "./utils";

describe("canUseContacts", () => {
  it.each([
    { shared: false, memberCount: 1, expected: true },
    { shared: true, memberCount: 1, expected: true },
    { shared: true, memberCount: 4, expected: true },
    { shared: false, memberCount: 2, expected: false },
  ])("shared: $shared, members: $memberCount → $expected", ({
    shared,
    memberCount,
    expected,
  }) => {
    expect(canUseContacts({ shared, memberCount })).toBe(expected);
  });
});

describe("reviewContactsCsv", () => {
  it("normalizes valid rows", () => {
    expect(
      reviewContactsCsv("Name,Email\n Jessie Smith ,Jessie@Example.com"),
    ).toEqual({
      contacts: [{ email: "jessie@example.com", name: "Jessie Smith" }],
      flagged: [],
    });
  });

  it("flags rows without a name instead of saving them", () => {
    expect(
      reviewContactsCsv(
        "name,email\nJessie,jessie@example.com\n,sam@example.com",
      ),
    ).toEqual({
      contacts: [{ email: "jessie@example.com", name: "Jessie" }],
      flagged: [{ email: "sam@example.com", name: "", problem: "missingName" }],
    });
  });

  it("flags missing and invalid addresses", () => {
    expect(
      reviewContactsCsv("name,email\nJessie,jessie@\nSam,").flagged,
    ).toEqual([
      { email: "jessie@", name: "Jessie", problem: "invalidEmail" },
      { email: "", name: "Sam", problem: "invalidEmail" },
    ]);
  });

  it("flags names that are too long", () => {
    const name = "a".repeat(101);
    expect(
      reviewContactsCsv(`name,email\n${name},a@example.com`).flagged,
    ).toEqual([{ email: "a@example.com", name, problem: "nameTooLong" }]);
  });

  it("keeps the first of two rows with the same address", () => {
    expect(
      reviewContactsCsv(
        "name,email\nJessie,jessie@example.com\nJess,JESSIE@example.com",
      ),
    ).toEqual({
      contacts: [{ email: "jessie@example.com", name: "Jessie" }],
      flagged: [
        { email: "JESSIE@example.com", name: "Jess", problem: "duplicate" },
      ],
    });
  });

  it("doesn't take another headed column as the name", () => {
    expect(reviewContactsCsv("email,phone\nsam@example.com,123456")).toEqual({
      contacts: [],
      flagged: [{ email: "sam@example.com", name: "", problem: "missingName" }],
    });
  });

  it("flags a first row missing its address in a file without a header", () => {
    expect(reviewContactsCsv("Jessie,\nSam,sam@example.com")).toEqual({
      contacts: [{ email: "sam@example.com", name: "Sam" }],
      flagged: [{ email: "", name: "Jessie", problem: "invalidEmail" }],
    });
  });

  it("finds no one in a file without addresses", () => {
    expect(reviewContactsCsv("name,phone\nJessie,123")).toEqual({
      contacts: [],
      flagged: [],
    });
  });
});
