import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  hasContactsAccess: vi.fn(),
  listContactsAfter: vi.fn(),
  getContact: vi.fn(),
  createContact: vi.fn(),
  updateContact: vi.fn(),
  deleteContact: vi.fn(),
  track: vi.fn(),
  prisma: { spaceApiKey: { findMany: vi.fn(), update: vi.fn() } },
}));

vi.mock("@rallly/database", () => ({ prisma: mocks.prisma, Prisma: {} }));
// The route also mounts the poll endpoints, whose imports read the env.
vi.mock("@/env", () => ({ env: {} }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/kv", async () => ({
  redis: (await import("../middleware/fake-redis")).createFakeRedis(),
}));
vi.mock("@/lib/posthog", () => ({
  track: mocks.track,
  identifyGroup: vi.fn(),
  flushPostHog: vi.fn(),
}));
vi.mock("@/features/contact/data", () => ({
  hasContactsAccess: mocks.hasContactsAccess,
  listContactsAfter: mocks.listContactsAfter,
  getContact: mocks.getContact,
  selectedContactsWhere: vi.fn(),
}));
vi.mock("@/features/contact/mutations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/contact/mutations")>()),
  createContact: mocks.createContact,
  updateContact: mocks.updateContact,
  deleteContact: mocks.deleteContact,
}));

import { Effect } from "effect";
import { hashApiKey } from "@/features/api-keys/utils";
import {
  ContactEmailTakenError,
  ContactNotFoundError,
} from "@/features/contact/mutations";
import { redis } from "@/lib/kv";
import type { FakeRedis } from "../middleware/fake-redis";
import { app } from "./[...route]/route";
import {
  contactResponseSchema,
  errorResponseSchema,
  listContactsSuccessResponseSchema,
} from "./schemas";

const rawKey = "sk_abcdefgh_ijklmnopqrstuvwxyz012345";
const apiKey = {
  id: "key-id",
  prefix: "abcdefgh",
  spaceId: "space-id",
  hashedKey: hashApiKey(rawKey),
  lastUsedAt: new Date(),
  expiresAt: null,
  revokedAt: null,
  space: { ownerId: "owner-id", tier: "pro", owner: { banned: false } },
};

const contact = {
  id: "contact-id",
  email: "alex@example.com",
  name: "Alex Kim",
  groups: [{ id: "group-id", name: "Committee" }],
  createdAt: new Date("2027-01-10T12:00:00Z"),
  updatedAt: new Date("2027-01-11T12:00:00Z"),
};

const contactBody = {
  ...contact,
  createdAt: "2027-01-10T12:00:00.000Z",
  updatedAt: "2027-01-11T12:00:00.000Z",
};

function request(method: string, path: string, body?: unknown) {
  return app.request(`/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${rawKey}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  const json = await res.json();
  expect(errorResponseSchema.parse(json).error.code).toBe(code);
  return json.error.message as string;
}

beforeEach(() => {
  vi.resetAllMocks();
  (redis as unknown as FakeRedis).reset();
  mocks.prisma.spaceApiKey.findMany.mockResolvedValue([apiKey]);
  mocks.hasContactsAccess.mockResolvedValue(true);
  mocks.getContact.mockResolvedValue(contact);
});

const endpoints = [
  ["GET", "/contacts", undefined],
  ["POST", "/contacts", { email: "alex@example.com", name: "Alex Kim" }],
  ["GET", "/contacts/contact-id", undefined],
  ["PATCH", "/contacts/contact-id", { name: "Alex" }],
  ["DELETE", "/contacts/contact-id", undefined],
] as const;

describe.each(endpoints)("%s %s", (method, path, body) => {
  it("refuses a missing API key", async () => {
    const res = await app.request(`/v1${path}`, { method });
    await expectError(res, 401, "UNAUTHORIZED");
  });

  it("refuses a space without Pro", async () => {
    mocks.prisma.spaceApiKey.findMany.mockResolvedValue([
      { ...apiKey, space: { ...apiKey.space, tier: "hobby" } },
    ]);
    await expectError(await request(method, path, body), 403, "SPACE_NOT_PRO");
  });

  it("refuses a space without contacts, before touching any", async () => {
    mocks.hasContactsAccess.mockResolvedValue(false);
    const res = await request(method, path, body);

    await expectError(res, 403, "CONTACTS_UNAVAILABLE");
    expect(mocks.hasContactsAccess).toHaveBeenCalledWith({
      spaceId: "space-id",
    });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("RateLimit-Limit")).not.toBeNull();
    for (const call of [
      mocks.listContactsAfter,
      mocks.getContact,
      mocks.createContact,
      mocks.updateContact,
      mocks.deleteContact,
    ]) {
      expect(call).not.toHaveBeenCalled();
    }
  });
});

describe("list contacts", () => {
  it("returns a page with the default limit", async () => {
    mocks.listContactsAfter.mockResolvedValue({
      contacts: [contact],
      nextCursor: "contact-id",
    });
    const res = await request("GET", "/contacts");

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const json = await res.json();
    expect(json).toEqual({ data: [contactBody], nextCursor: "contact-id" });
    listContactsSuccessResponseSchema.parse(json);
    expect(mocks.listContactsAfter).toHaveBeenCalledWith({
      spaceId: "space-id",
      email: undefined,
      groupId: undefined,
      cursor: undefined,
      limit: 20,
    });
  });

  it("passes the filters on, with the address normalized", async () => {
    mocks.listContactsAfter.mockResolvedValue({
      contacts: [],
      nextCursor: null,
    });
    await request(
      "GET",
      "/contacts?email=Alex%2Bwork%40Example.com&groupId=g1&cursor=c1&limit=100",
    );

    expect(mocks.listContactsAfter).toHaveBeenCalledWith({
      spaceId: "space-id",
      email: "alex+work@example.com",
      groupId: "g1",
      cursor: "c1",
      limit: 100,
    });
  });

  it.each([
    "limit=0",
    "limit=101",
    "email=nope",
    "groupId=",
  ])("rejects %s", async (query) => {
    const res = await request("GET", `/contacts?${query}`);
    await expectError(res, 400, "VALIDATION_ERROR");
  });
});

describe("create a contact", () => {
  it("creates it for the space, credited to its owner", async () => {
    mocks.createContact.mockReturnValue(
      Effect.succeed({ contactId: "contact-id", created: true }),
    );
    const res = await request("POST", "/contacts", {
      email: " Alex@Example.com ",
      name: " Alex Kim ",
    });

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toEqual({ data: contactBody });
    contactResponseSchema.parse(json);
    expect(mocks.createContact).toHaveBeenCalledWith({
      spaceId: "space-id",
      email: "alex@example.com",
      name: "Alex Kim",
      source: "api",
      createdById: "owner-id",
    });
    expect(mocks.track).toHaveBeenCalledWith(
      { id: "owner-id", isGuest: false },
      expect.objectContaining({
        event: "contacts:contact_create",
        groups: { space: "space-id" },
      }),
    );
  });

  it("refuses an address that is a contact already", async () => {
    mocks.createContact.mockReturnValue(
      Effect.fail(new ContactEmailTakenError()),
    );
    const res = await request("POST", "/contacts", {
      email: "alex@example.com",
      name: "Alex",
    });
    await expectError(res, 409, "CONTACT_EMAIL_TAKEN");
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it.each([
    ["no name", { email: "alex@example.com" }],
    ["a blank name", { email: "alex@example.com", name: " " }],
    ["a bad address", { email: "nope", name: "Alex" }],
    [
      "an unknown field",
      { email: "alex@example.com", name: "Alex", source: "manual" },
    ],
  ])("rejects %s", async (_, body) => {
    const res = await request("POST", "/contacts", body);
    await expectError(res, 400, "VALIDATION_ERROR");
    expect(mocks.createContact).not.toHaveBeenCalled();
  });
});

describe("get a contact", () => {
  it("returns it", async () => {
    const res = await request("GET", "/contacts/contact-id");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: contactBody });
    expect(mocks.getContact).toHaveBeenCalledWith({
      spaceId: "space-id",
      id: "contact-id",
    });
  });

  it("answers 404 when it isn't in the space", async () => {
    mocks.getContact.mockResolvedValue(null);
    const res = await request("GET", "/contacts/other");
    await expectError(res, 404, "CONTACT_NOT_FOUND");
  });
});

describe("update a contact", () => {
  it("changes only the fields sent", async () => {
    mocks.updateContact.mockReturnValue(Effect.void);
    const res = await request("PATCH", "/contacts/contact-id", {
      name: "Alex Kim",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: contactBody });
    expect(mocks.updateContact).toHaveBeenCalledWith({
      spaceId: "space-id",
      id: "contact-id",
      email: undefined,
      name: "Alex Kim",
    });
  });

  it("maps the refusals", async () => {
    mocks.updateContact.mockReturnValueOnce(
      Effect.fail(new ContactNotFoundError()),
    );
    await expectError(
      await request("PATCH", "/contacts/other", { name: "Alex" }),
      404,
      "CONTACT_NOT_FOUND",
    );

    mocks.updateContact.mockReturnValueOnce(
      Effect.fail(new ContactEmailTakenError()),
    );
    await expectError(
      await request("PATCH", "/contacts/contact-id", { email: "b@b.com" }),
      409,
      "CONTACT_EMAIL_TAKEN",
    );
  });

  it.each([
    ["an empty body", {}],
    ["a null name", { name: null }],
    ["an unknown field", { name: "Alex", groups: [] }],
  ])("rejects %s", async (_, body) => {
    const res = await request("PATCH", "/contacts/contact-id", body);
    await expectError(res, 400, "VALIDATION_ERROR");
    expect(mocks.updateContact).not.toHaveBeenCalled();
  });
});

describe("delete a contact", () => {
  it("deletes it", async () => {
    mocks.deleteContact.mockReturnValue(Effect.void);
    const res = await request("DELETE", "/contacts/contact-id");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: { id: "contact-id", deleted: true },
    });
    expect(mocks.deleteContact).toHaveBeenCalledWith({
      spaceId: "space-id",
      id: "contact-id",
    });
  });

  it("answers 404 when it isn't in the space", async () => {
    mocks.deleteContact.mockReturnValue(
      Effect.fail(new ContactNotFoundError()),
    );
    const res = await request("DELETE", "/contacts/other");
    await expectError(res, 404, "CONTACT_NOT_FOUND");
  });
});

it("documents every contact endpoint, with required bodies", async () => {
  const spec = await (await app.request("/v1/openapi")).json();
  expect(Object.keys(spec.paths["/v1/contacts"]).sort()).toEqual([
    "get",
    "post",
  ]);
  const one = spec.paths["/v1/contacts/{contactId}"];
  expect(Object.keys(one).sort()).toEqual(["delete", "get", "patch"]);
  expect(one.patch.requestBody.required).toBe(true);
  for (const code of [
    "CONTACTS_UNAVAILABLE",
    "CONTACT_NOT_FOUND",
    "CONTACT_EMAIL_TAKEN",
  ]) {
    expect(spec.info.description).toContain(`\`${code}\``);
  }
});
