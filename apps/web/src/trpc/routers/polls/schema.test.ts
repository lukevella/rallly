import { describe, expect, it } from "vitest";
import { timeZoneInput } from "./schema";

describe("timeZoneInput", () => {
  it("normalizes an empty string to null", () => {
    expect(timeZoneInput.parse("")).toBeNull();
  });

  it("passes a timezone through unchanged", () => {
    expect(timeZoneInput.parse("Europe/Berlin")).toBe("Europe/Berlin");
  });

  it("keeps undefined as undefined so modify can mean 'leave unchanged'", () => {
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
