import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  getApiContactScope: vi.fn(),
  listContactGroupsAfter: vi.fn(),
  getContactGroup: vi.fn(),
  createContactGroup: vi.fn(),
  renameContactGroup: vi.fn(),
  deleteContactGroup: vi.fn(),
  addContactsToGroupById: vi.fn(),
  removeContactFromGroup: vi.fn(),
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
  getApiContactScope: mocks.getApiContactScope,
  selectedContactsWhere: vi.fn(),
  createContactScope: vi.fn(),
}));
vi.mock("@/features/contact/group/data", () => ({
  listContactGroupsAfter: mocks.listContactGroupsAfter,
  getContactGroup: mocks.getContactGroup,
}));
vi.mock("@/features/contact/group/mutations", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/contact/group/mutations")
  >()),
  createContactGroup: mocks.createContactGroup,
  renameContactGroup: mocks.renameContactGroup,
  deleteContactGroup: mocks.deleteContactGroup,
  addContactsToGroupById: mocks.addContactsToGroupById,
  removeContactFromGroup: mocks.removeContactFromGroup,
}));

import { Effect } from "effect";
import { hashApiKey } from "@/features/api-keys/utils";
import {
  ContactGroupFullError,
  ContactGroupNameTakenError,
  ContactGroupNotFoundError,
  ContactNotInGroupError,
  UnknownContactError,
} from "@/features/contact/group/mutations";
import { redis } from "@/lib/kv";
import type { FakeRedis } from "../middleware/fake-redis";
import { app } from "./[...route]/route";
import {
  contactGroupResponseSchema,
  errorResponseSchema,
  listContactGroupsSuccessResponseSchema,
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

const scope = {
  spaceId: "space-id",
  createdBy: "owner-id",
  spaceOwnerId: "owner-id",
};
const owner = { spaceId: "space-id", userId: "owner-id" };

const group = {
  id: "group-id",
  name: "Committee",
  contactCount: 2,
  createdAt: new Date("2027-01-10T12:00:00Z"),
  updatedAt: new Date("2027-01-11T12:00:00Z"),
};

const groupBody = {
  ...group,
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
}

async function expectGroup(res: Response, status = 200) {
  expect(res.status).toBe(status);
  const json = await res.json();
  expect(json).toEqual({ data: groupBody });
  contactGroupResponseSchema.parse(json);
  expect(mocks.getContactGroup).toHaveBeenCalledWith({
    scope,
    id: "group-id",
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  (redis as unknown as FakeRedis).reset();
  mocks.prisma.spaceApiKey.findMany.mockResolvedValue([apiKey]);
  mocks.getApiContactScope.mockResolvedValue(scope);
  mocks.getContactGroup.mockResolvedValue(group);
});

const endpoints = [
  ["GET", "/contact-groups", undefined],
  ["POST", "/contact-groups", { name: "Committee" }],
  ["GET", "/contact-groups/group-id", undefined],
  ["PATCH", "/contact-groups/group-id", { name: "Board" }],
  ["DELETE", "/contact-groups/group-id", undefined],
  ["POST", "/contact-groups/group-id/contacts", { contactIds: ["c1"] }],
  ["DELETE", "/contact-groups/group-id/contacts/c1", undefined],
] as const;

describe.each(endpoints)("%s %s", (method, path, body) => {
  it("refuses a missing API key and keeps the answer out of caches", async () => {
    const res = await app.request(`/v1${path}`, { method });
    await expectError(res, 401, "UNAUTHORIZED");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("refuses a space without Pro", async () => {
    mocks.prisma.spaceApiKey.findMany.mockResolvedValue([
      { ...apiKey, space: { ...apiKey.space, tier: "hobby" } },
    ]);
    await expectError(await request(method, path, body), 403, "SPACE_NOT_PRO");
  });
});

describe("list contact groups", () => {
  it("returns a page with the default limit", async () => {
    mocks.listContactGroupsAfter.mockResolvedValue({
      groups: [group],
      nextCursor: "group-id",
    });
    const res = await request("GET", "/contact-groups");

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ data: [groupBody], nextCursor: "group-id" });
    listContactGroupsSuccessResponseSchema.parse(json);
    expect(mocks.listContactGroupsAfter).toHaveBeenCalledWith({
      scope,
      cursor: undefined,
      limit: 20,
    });
  });

  it("passes the cursor and limit on", async () => {
    mocks.listContactGroupsAfter.mockResolvedValue({
      groups: [],
      nextCursor: null,
    });
    await request("GET", "/contact-groups?cursor=g1&limit=100");
    expect(mocks.listContactGroupsAfter).toHaveBeenCalledWith({
      scope,
      cursor: "g1",
      limit: 100,
    });
  });

  it.each(["limit=0", "limit=101"])("rejects %s", async (query) => {
    const res = await request("GET", `/contact-groups?${query}`);
    await expectError(res, 400, "VALIDATION_ERROR");
  });
});

describe("create a contact group", () => {
  it("creates it for the space's owner", async () => {
    mocks.createContactGroup.mockReturnValue(
      Effect.succeed({
        group: { id: "group-id", name: "Committee" },
        count: 0,
      }),
    );
    const res = await request("POST", "/contact-groups", {
      name: " Committee ",
    });

    await expectGroup(res, 201);
    expect(mocks.createContactGroup).toHaveBeenCalledWith({
      ...owner,
      name: "Committee",
    });
    expect(mocks.track).toHaveBeenCalledWith(
      { id: "owner-id", isGuest: false },
      expect.objectContaining({
        event: "contacts:group_create",
        groups: { space: "space-id" },
      }),
    );
  });

  it("refuses a name another group has", async () => {
    mocks.createContactGroup.mockReturnValue(
      Effect.fail(new ContactGroupNameTakenError()),
    );
    const res = await request("POST", "/contact-groups", { name: "Committee" });
    await expectError(res, 409, "CONTACT_GROUP_NAME_TAKEN");
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it.each([
    ["no name", {}],
    ["a blank name", { name: " " }],
    ["a long name", { name: "a".repeat(51) }],
    ["an unknown field", { name: "Committee", contactIds: ["c1"] }],
  ])("rejects %s", async (_, body) => {
    const res = await request("POST", "/contact-groups", body);
    await expectError(res, 400, "VALIDATION_ERROR");
    expect(mocks.createContactGroup).not.toHaveBeenCalled();
  });
});

describe("get a contact group", () => {
  it("returns it", async () => {
    await expectGroup(await request("GET", "/contact-groups/group-id"));
  });

  it("answers 404 when the key can't reach it", async () => {
    mocks.getContactGroup.mockResolvedValue(null);
    const res = await request("GET", "/contact-groups/other");
    await expectError(res, 404, "CONTACT_GROUP_NOT_FOUND");
  });
});

describe("rename a contact group", () => {
  it("renames it", async () => {
    mocks.renameContactGroup.mockReturnValue(Effect.void);
    const res = await request("PATCH", "/contact-groups/group-id", {
      name: "Committee",
    });
    await expectGroup(res);
    expect(mocks.renameContactGroup).toHaveBeenCalledWith({
      ...owner,
      id: "group-id",
      name: "Committee",
    });
  });

  it.each([
    [new ContactGroupNotFoundError(), 404, "CONTACT_GROUP_NOT_FOUND"],
    [new ContactGroupNameTakenError(), 409, "CONTACT_GROUP_NAME_TAKEN"],
  ])("maps %s", async (error, status, code) => {
    mocks.renameContactGroup.mockReturnValue(Effect.fail(error));
    const res = await request("PATCH", "/contact-groups/group-id", {
      name: "Board",
    });
    await expectError(res, status, code);
  });

  it("rejects an empty body", async () => {
    const res = await request("PATCH", "/contact-groups/group-id", {});
    await expectError(res, 400, "VALIDATION_ERROR");
    expect(mocks.renameContactGroup).not.toHaveBeenCalled();
  });
});

describe("delete a contact group", () => {
  it("deletes it", async () => {
    mocks.deleteContactGroup.mockReturnValue(Effect.void);
    const res = await request("DELETE", "/contact-groups/group-id");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: { id: "group-id", deleted: true },
    });
    expect(mocks.deleteContactGroup).toHaveBeenCalledWith({
      ...owner,
      id: "group-id",
    });
  });

  it("answers 404 when the key can't reach it", async () => {
    mocks.deleteContactGroup.mockReturnValue(
      Effect.fail(new ContactGroupNotFoundError()),
    );
    const res = await request("DELETE", "/contact-groups/other");
    await expectError(res, 404, "CONTACT_GROUP_NOT_FOUND");
  });
});

describe("add contacts to a group", () => {
  const path = "/contact-groups/group-id/contacts";

  it("adds them and returns the group", async () => {
    mocks.addContactsToGroupById.mockReturnValue(Effect.void);
    await expectGroup(
      await request("POST", path, { contactIds: ["c1", "c2"] }),
    );
    expect(mocks.addContactsToGroupById).toHaveBeenCalledWith({
      ...owner,
      groupId: "group-id",
      contactIds: ["c1", "c2"],
    });
  });

  it.each([
    [new ContactGroupNotFoundError(), 404, "CONTACT_GROUP_NOT_FOUND"],
    [new UnknownContactError(), 400, "UNKNOWN_CONTACT"],
    [new ContactGroupFullError(), 409, "CONTACT_GROUP_FULL"],
  ])("maps %s", async (error, status, code) => {
    mocks.addContactsToGroupById.mockReturnValue(Effect.fail(error));
    const res = await request("POST", path, { contactIds: ["c1"] });
    await expectError(res, status, code);
  });

  it.each([
    ["no ids", { contactIds: [] }],
    ["a blank id", { contactIds: [""] }],
    ["over 100 ids", { contactIds: Array.from({ length: 101 }, String) }],
  ])("rejects %s", async (_, body) => {
    await expectError(
      await request("POST", path, body),
      400,
      "VALIDATION_ERROR",
    );
    expect(mocks.addContactsToGroupById).not.toHaveBeenCalled();
  });
});

describe("remove a contact from a group", () => {
  const path = "/contact-groups/group-id/contacts/c1";

  it("removes it and returns the group", async () => {
    mocks.removeContactFromGroup.mockReturnValue(Effect.void);
    await expectGroup(await request("DELETE", path));
    expect(mocks.removeContactFromGroup).toHaveBeenCalledWith({
      ...owner,
      groupId: "group-id",
      contactId: "c1",
    });
  });

  it.each([
    [new ContactGroupNotFoundError(), "CONTACT_GROUP_NOT_FOUND"],
    [new ContactNotInGroupError(), "CONTACT_NOT_FOUND"],
  ])("maps %s", async (error, code) => {
    mocks.removeContactFromGroup.mockReturnValue(Effect.fail(error));
    await expectError(await request("DELETE", path), 404, code);
  });
});

it("documents every contact group endpoint, with required bodies", async () => {
  const spec = await (await app.request("/v1/openapi")).json();
  const methods = (path: string) => Object.keys(spec.paths[path]).sort();
  const one = "/v1/contact-groups/{groupId}";
  expect(methods("/v1/contact-groups")).toEqual(["get", "post"]);
  expect(methods(one)).toEqual(["delete", "get", "patch"]);
  expect(methods(`${one}/contacts`)).toEqual(["post"]);
  expect(methods(`${one}/contacts/{contactId}`)).toEqual(["delete"]);
  expect(spec.paths[one].patch.requestBody.required).toBe(true);
  for (const code of [
    "UNKNOWN_CONTACT",
    "CONTACT_NOT_FOUND",
    "CONTACT_GROUP_NOT_FOUND",
    "CONTACT_GROUP_NAME_TAKEN",
    "CONTACT_GROUP_FULL",
  ]) {
    expect(spec.info.description).toContain(`\`${code}\``);
  }
});
