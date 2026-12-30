import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockIsFeatureEnabled = vi.fn();
const mockGetApiPollQuota = vi.fn();

vi.mock("@/lib/feature-flags/server", () => ({
  isFeatureEnabled: (feature: string) => mockIsFeatureEnabled(feature),
}));

vi.mock("@/features/space/loaders", () => ({
  loadActiveSpace: () => Promise.resolve({ id: "space-1" }),
}));

vi.mock("@/features/api-keys/quota/data", () => ({
  getApiPollQuota: (args: unknown) => mockGetApiPollQuota(args),
}));

import { loadApiPollQuota } from "./loaders";

describe("loadApiPollQuota", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null without reading the quota when the switch is off", async () => {
    mockIsFeatureEnabled.mockReturnValue(false);

    await expect(loadApiPollQuota()).resolves.toBeNull();
    expect(mockIsFeatureEnabled).toHaveBeenCalledWith("apiPollQuota");
    expect(mockGetApiPollQuota).not.toHaveBeenCalled();
  });

  it("returns the active space's quota when the switch is on", async () => {
    const quota = { limit: 250, used: 12 };
    mockIsFeatureEnabled.mockReturnValue(true);
    mockGetApiPollQuota.mockResolvedValue(quota);

    await expect(loadApiPollQuota()).resolves.toEqual(quota);
    expect(mockGetApiPollQuota).toHaveBeenCalledWith({
      spaceId: "space-1",
      now: expect.any(Date),
    });
  });
});
