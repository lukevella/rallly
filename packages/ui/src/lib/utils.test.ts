import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("resolves conflicts between viewport-unit and standard sizing utilities", () => {
    expect(cn("min-h-svh", "min-h-full")).toBe("min-h-full");
  });

  it("does not treat text-wrap utilities as text colors", () => {
    expect(cn("text-pretty", "text-muted-foreground")).toBe(
      "text-pretty text-muted-foreground",
    );
  });

  it("resolves conflicts within the same class group", () => {
    expect(cn("text-balance", "text-pretty")).toBe("text-pretty");
    expect(cn("text-sm", "text-base")).toBe("text-base");
  });

  it.each([
    "rounded-control-xs",
    "rounded-control-sm",
    "rounded-control",
    "rounded-control-lg",
    "rounded-popup",
    "rounded-dock",
  ])("merges the custom radius %s with other radii", (radius) => {
    expect(cn(radius, "rounded-full")).toBe("rounded-full");
    expect(cn("rounded-md", radius)).toBe(radius);
    expect(cn(radius, "rounded-none", radius)).toBe(radius);
  });

  it("resolves conflicts between custom radii", () => {
    expect(cn("rounded-control", "rounded-popup")).toBe("rounded-popup");
    expect(cn("rounded-popup", "rounded-control")).toBe("rounded-control");
    expect(cn("rounded-t-control", "rounded-popup")).toBe("rounded-popup");
    expect(cn("hover:rounded-control", "rounded-popup")).toBe(
      "hover:rounded-control rounded-popup",
    );
  });

  it("joins conditional inputs", () => {
    expect(cn("px-2", false, null, ["py-1", { "px-4": true }])).toBe(
      "py-1 px-4",
    );
  });
});
