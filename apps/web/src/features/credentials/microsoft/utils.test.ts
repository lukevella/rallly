import { expect, it } from "vitest";
import { hasMicrosoftScopes } from "./utils";

const required = [
  "openid",
  "offline_access",
  "User.Read",
  "Calendars.ReadBasic",
];

it("accepts the names Microsoft gives the granted permissions", () => {
  expect(
    hasMicrosoftScopes(["User.Read", "Calendars.ReadBasic"], required),
  ).toBe(true);
  expect(
    hasMicrosoftScopes(
      [
        "https://graph.microsoft.com/User.Read",
        "https://graph.microsoft.com/calendars.readbasic",
      ],
      required,
    ),
  ).toBe(true);
});

it("rejects a grant without one of the permissions", () => {
  expect(hasMicrosoftScopes(["openid", "User.Read"], required)).toBe(false);
});
