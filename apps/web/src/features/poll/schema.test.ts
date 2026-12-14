import { describe, expect, it } from "vitest";
import { encodedOptionInput, timeZoneInput, wallTimeInput } from "./schema";

describe("timeZoneInput", () => {
  it("normalizes an empty string to null", () => {
    expect(timeZoneInput.parse("")).toBeNull();
  });

  it("passes a timezone through unchanged", () => {
    expect(timeZoneInput.parse("Europe/Berlin")).toBe("Europe/Berlin");
  });

  it("keeps undefined as undefined so an edit can mean 'leave unchanged'", () => {
    expect(timeZoneInput.parse(undefined)).toBeUndefined();
  });

  it("keeps null as null", () => {
    expect(timeZoneInput.parse(null)).toBeNull();
  });

  it("accepts UTC, which the client sends when it can't detect a zone", () => {
    expect(timeZoneInput.parse("UTC")).toBe("UTC");
  });

  it("keeps a legacy spelling as sent", () => {
    expect(timeZoneInput.parse("Asia/Calcutta")).toBe("Asia/Calcutta");
  });

  it("rejects a string that isn't an IANA time zone", () => {
    expect(timeZoneInput.safeParse("Not/A_Timezone").success).toBe(false);
    expect(timeZoneInput.safeParse("hello").success).toBe(false);
  });
});

describe("wallTimeInput", () => {
  it("accepts a date and a time", () => {
    expect(wallTimeInput.parse("2027-03-01")).toBe("2027-03-01");
    expect(wallTimeInput.parse("2027-03-01T09:00:00")).toBe(
      "2027-03-01T09:00:00",
    );
  });

  it("rejects a string that isn't a wall time", () => {
    expect(wallTimeInput.safeParse("").success).toBe(false);
    expect(wallTimeInput.safeParse("not a date").success).toBe(false);
    expect(wallTimeInput.safeParse("2027-03-01T09:00:00Z").success).toBe(false);
  });
});

describe("encodedOptionInput", () => {
  it("accepts a date and a time slot", () => {
    expect(encodedOptionInput.parse("2027-03-01")).toBe("2027-03-01");
    expect(
      encodedOptionInput.parse("2027-03-01T09:00:00/2027-03-01T10:00:00"),
    ).toBe("2027-03-01T09:00:00/2027-03-01T10:00:00");
  });

  it("rejects an unreadable start or end", () => {
    expect(encodedOptionInput.safeParse("").success).toBe(false);
    expect(encodedOptionInput.safeParse("2027-03-01T09:00:00/").success).toBe(
      false,
    );
    expect(encodedOptionInput.safeParse("x/2027-03-01T10:00:00").success).toBe(
      false,
    );
    expect(
      encodedOptionInput.safeParse("2027-03-01/2027-03-02/2027-03-03").success,
    ).toBe(false);
  });
});
