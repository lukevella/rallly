import { describe, expect, it } from "vitest";
import { cities, findCityForTimeZone, getCity } from "./cities";

describe("cities", () => {
  it("only uses valid time zones", () => {
    for (const city of cities) {
      expect(
        () => new Intl.DateTimeFormat("en", { timeZone: city.timeZone }),
      ).not.toThrow();
    }
  });

  it("has unique ids", () => {
    expect(new Set(cities.map((c) => c.id)).size).toBe(cities.length);
  });

  it("covers enough cities", () => {
    expect(cities.length).toBeGreaterThanOrEqual(250);
  });

  it("looks up cities", () => {
    expect(getCity("dubai")?.timeZone).toBe("Asia/Dubai");
    expect(getCity("nowhere")).toBeUndefined();
    expect(findCityForTimeZone("Europe/London")?.id).toBe("london");
    expect(findCityForTimeZone("Etc/Unknown")).toBeUndefined();
    expect(findCityForTimeZone("Asia/Calcutta")?.timeZone).toBe("Asia/Kolkata");
    expect(findCityForTimeZone("Europe/Kiev")?.timeZone).toBe("Europe/Kyiv");
  });
});
