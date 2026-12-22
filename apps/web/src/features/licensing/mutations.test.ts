import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Database } from "@/lib/effect/db";
import { setInstanceLicense } from "./mutations";

const mockTransaction = vi.fn();
const mockDeleteMany = vi.fn();
const mockCreate = vi.fn();

const database = Database.layer(
  () =>
    ({
      $transaction: mockTransaction,
      instanceLicense: {
        deleteMany: mockDeleteMany,
        create: mockCreate,
      },
    }) as never,
);

// setInstanceLicense doesn't touch it, but importing the module pulls in
// the Stripe client for createLicenseCheckoutSession.
vi.mock("@rallly/billing", () => ({}));

const license = {
  key: "RLYV4-AAAA-BBBB-CCCC-DDDD-00199",
  licenseeName: "Probe Licensee",
  licenseeEmail: "probe@example.com",
  issuedAt: new Date("2026-01-01T00:00:00Z"),
  expiresAt: null,
  seats: 5,
  type: "PLUS" as const,
  whiteLabelAddon: false,
};

describe("setInstanceLicense", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransaction.mockResolvedValue([]);
  });

  /**
   * An instance holds exactly one license. Activating a key used to call
   * create() directly, so re-entering the key already installed hit the
   * license_key unique index. Prisma's P2002 surfaced through safe-action's
   * handleServerError as a bare "INTERNAL_SERVER_ERROR" — the control panel
   * showed an internal-error toast even though the licensing API returned 200.
   */
  it("clears the existing license before inserting, so re-activating the same key cannot collide", async () => {
    await Effect.runPromise(
      setInstanceLicense(license).pipe(Effect.provide(database)),
    );

    expect(mockDeleteMany).toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ licenseKey: license.key }),
    });

    // Both operations must be in one transaction, or a failed insert would
    // leave the instance with no license at all.
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockTransaction.mock.calls[0][0]).toHaveLength(2);
  });

  it("replaces a different installed key rather than accumulating rows", async () => {
    await Effect.runPromise(
      setInstanceLicense({
        ...license,
        key: "RLYV4-ZZZZ-YYYY-XXXX-WWWW-99999",
      }).pipe(Effect.provide(database)),
    );

    // loadInstanceLicense reads the first row by id, so a stale row left
    // behind here would keep winning over the key just activated.
    expect(mockDeleteMany).toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        licenseKey: "RLYV4-ZZZZ-YYYY-XXXX-WWWW-99999",
      }),
    });
  });
});
