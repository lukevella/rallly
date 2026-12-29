import { describe, expect, it } from "vitest";
import { getMajorVersion, isOutdated, resolveUpdateStatus } from "./utils";

describe("getMajorVersion", () => {
  it("extracts the major from a tagged version", () => {
    expect(getMajorVersion("v4.5.1")).toBe(4);
  });

  it("extracts the major from an untagged version", () => {
    expect(getMajorVersion("4.5.1")).toBe(4);
  });

  it("ignores prerelease suffixes", () => {
    expect(getMajorVersion("5.0.0-beta.1")).toBe(5);
  });

  it("returns null for non-version strings", () => {
    expect(getMajorVersion("unknown")).toBeNull();
    expect(getMajorVersion("")).toBeNull();
  });

  it("rejects malformed versions with numeric prefixes", () => {
    expect(getMajorVersion("4foo")).toBeNull();
    expect(getMajorVersion("4.5x")).toBeNull();
  });
});

describe("isOutdated", () => {
  it("detects an older patch version", () => {
    expect(isOutdated("4.1.0", "4.1.1")).toBe(true);
  });

  it("detects an older minor version numerically", () => {
    expect(isOutdated("4.9.0", "4.10.0")).toBe(true);
  });

  it("treats equal versions as current", () => {
    expect(isOutdated("v4.2.0", "v4.2.0")).toBe(false);
  });

  it("treats newer versions as current", () => {
    expect(isOutdated("4.10.0", "4.9.0")).toBe(false);
  });

  it("compares across majors without guarding", () => {
    expect(isOutdated("4.2.0", "5.0.0")).toBe(true);
  });

  it("ignores prerelease suffixes", () => {
    expect(isOutdated("4.2.0-beta.1", "4.2.0")).toBe(false);
  });
});

describe("resolveUpdateStatus", () => {
  const advisory = { ghsaId: "GHSA-1", url: "https://example.com/1" };
  const release = {
    latest: "v4.6.0",
    url: "https://example.com/v4.6.0",
    publishedAt: "2026-12-01T00:00:00Z",
  };
  const nextMajor = {
    version: "v5.0.0",
    migrationGuideUrl: "https://example.com/v5",
  };

  it("offers a newer release of the same major", () => {
    expect(
      resolveUpdateStatus({ version: "4.5.1", response: release }),
    ).toEqual({
      status: "update-available",
      ...release,
      security: false,
      advisories: [],
      newMajor: null,
    });
  });

  it("is up to date on the latest release, even with the security flag", () => {
    expect(
      resolveUpdateStatus({
        version: "4.6.0",
        response: { ...release, security: true, advisories: [advisory] },
      }),
    ).toEqual({ status: "up-to-date", newMajor: null });
  });

  it("never offers a release of another major as an update", () => {
    expect(
      resolveUpdateStatus({
        version: "4.5.1",
        response: { ...release, latest: "v5.0.0" },
      }),
    ).toEqual({ status: "up-to-date", newMajor: null });
  });

  it("is up to date when the release is incomplete", () => {
    expect(
      resolveUpdateStatus({
        version: "4.5.1",
        response: { ...release, publishedAt: null },
      }),
    ).toEqual({ status: "up-to-date", newMajor: null });
  });

  it("lists advisories only with the security flag", () => {
    expect(
      resolveUpdateStatus({
        version: "4.5.1",
        response: { ...release, security: true, advisories: [advisory] },
      }),
    ).toMatchObject({ security: true, advisories: [advisory] });
    expect(
      resolveUpdateStatus({
        version: "4.5.1",
        response: { ...release, advisories: [advisory] },
      }),
    ).toMatchObject({ security: false, advisories: [] });
  });

  it("reports a later major next to the update", () => {
    expect(
      resolveUpdateStatus({
        version: "4.6.0",
        response: {
          ...release,
          newMajor: { ...nextMajor, security: true, advisories: [advisory] },
        },
      }),
    ).toEqual({
      status: "up-to-date",
      newMajor: {
        major: 5,
        migrationGuideUrl: nextMajor.migrationGuideUrl,
        security: true,
        advisories: [advisory],
      },
    });
  });

  it("ignores a new major that is not later than the running one", () => {
    expect(
      resolveUpdateStatus({
        version: "5.0.0",
        response: { newMajor: nextMajor },
      }),
    ).toEqual({ status: "up-to-date", newMajor: null });
  });
});
