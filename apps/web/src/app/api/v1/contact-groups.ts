import { Effect } from "effect";
import type { Context } from "hono";
import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import { after } from "next/server";
import { getApiContactScope } from "@/features/contact/data";
import { CONTACT_GROUP_MAX_CONTACTS } from "@/features/contact/group/constants";
import {
  getContactGroup,
  listContactGroupsAfter,
} from "@/features/contact/group/data";
import {
  addContactsToGroupById,
  createContactGroup,
  deleteContactGroup,
  removeContactFromGroup,
  renameContactGroup,
} from "@/features/contact/group/mutations";
import type { AuthorizedSpaceId } from "@/features/space/types";
import { runEffect } from "@/lib/effect/run";
import { flushPostHog, track } from "@/lib/posthog";
import { apiError, validationHook } from "../middleware/api-error";
import { spaceApiKeyAuth } from "../middleware/api-key";
import { rateLimit } from "../middleware/rate-limit";
import {
  addContactsToGroupInputSchema,
  contactGroupResponseSchema,
  createContactGroupInputSchema,
  deleteContactGroupSuccessResponseSchema,
  listContactGroupsQuerySchema,
  listContactGroupsSuccessResponseSchema,
  updateContactGroupInputSchema,
} from "./schemas";
import type { Env } from "./shared";
import { commonResponses, errorContent } from "./shared";

const groupContent = {
  "application/json": { schema: resolver(contactGroupResponseSchema) },
};

const notFoundResponse = {
  description: "Contact group not found (`CONTACT_GROUP_NOT_FOUND`)",
  content: errorContent,
};

const nameTakenResponse = {
  description:
    "Another contact group already has the name (`CONTACT_GROUP_NAME_TAKEN`)",
  content: errorContent,
};

const refusals = {
  groupNotFound: {
    status: 404,
    code: "CONTACT_GROUP_NOT_FOUND",
    message: "Contact group not found or not available to this API key.",
  },
  contactNotInGroup: {
    status: 404,
    code: "CONTACT_NOT_FOUND",
    message: "Contact not found in this group.",
  },
  unknownContact: {
    status: 400,
    code: "UNKNOWN_CONTACT",
    message:
      "contactIds contains an id that is not a contact available to this API key. No contact was added.",
  },
  nameTaken: {
    status: 409,
    code: "CONTACT_GROUP_NAME_TAKEN",
    message: "Another contact group already has this name.",
  },
  groupFull: {
    status: 409,
    code: "CONTACT_GROUP_FULL",
    message: `A group has at most ${CONTACT_GROUP_MAX_CONTACTS} contacts. No contact was added.`,
  },
} as const;

type Refusal = keyof typeof refusals;

function refuse(c: Context, refusal: Refusal) {
  const { status, code, message } = refusals[refusal];
  return c.json(apiError(code, message), status);
}

const refusedAs = (refusal: Refusal) => () => Effect.succeed(refusal);

type ContactGroup = NonNullable<Awaited<ReturnType<typeof getContactGroup>>>;

const toGroupResponse = (group: ContactGroup) => ({
  id: group.id,
  name: group.name,
  contactCount: group.contactCount,
  createdAt: group.createdAt.toISOString(),
  updatedAt: group.updatedAt.toISOString(),
});

/** Answers with the group as it is now, or 404 when it is gone. */
async function respondWithGroup(
  c: Context,
  {
    spaceId,
    groupId,
    status = 200,
  }: { spaceId: AuthorizedSpaceId; groupId: string; status?: 200 | 201 },
) {
  const group = await getContactGroup({
    scope: await getApiContactScope({ spaceId }),
    id: groupId,
  });
  if (!group) {
    return refuse(c, "groupNotFound");
  }
  return c.json(
    contactGroupResponseSchema.parse({ data: toGroupResponse(group) }),
    status,
  );
}

export const contactGroupRoutes = new Hono<Env>();

contactGroupRoutes.get(
  "/contact-groups",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Contact groups"],
    summary: "List contact groups",
    description: [
      "Lists the contact groups in the space associated with the API key. When collaboration is off, these are the space owner's groups, and other members' groups are never returned. The order is stable but not alphabetical, so reading every page returns each group once, even when groups are renamed or deleted in between.",
      "",
      "To list the contacts in a group, use `GET /contacts?groupId=`. Results are paginated with a cursor: pass the `nextCursor` value from the previous response to fetch the next page.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Successful response",
        content: {
          "application/json": {
            schema: resolver(listContactGroupsSuccessResponseSchema),
          },
        },
      },
      400: { description: "Invalid query parameters", content: errorContent },
      ...commonResponses,
    },
  }),
  validator("query", listContactGroupsQuerySchema, validationHook),
  async (c) => {
    const { cursor, limit } = c.req.valid("query");
    const { spaceId } = c.get("apiAuth");

    const { groups, nextCursor } = await listContactGroupsAfter({
      scope: await getApiContactScope({ spaceId }),
      cursor,
      limit,
    });

    return c.json(
      listContactGroupsSuccessResponseSchema.parse({
        data: groups.map(toGroupResponse),
        nextCursor,
      }),
    );
  },
);

contactGroupRoutes.post(
  "/contact-groups",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Contact groups"],
    summary: "Create a contact group",
    description:
      "Creates an empty group in the space associated with the API key and responds with `201 Created` and the group. Everyone in the space can see it when collaboration is on, and only the space owner when it is off. Add contacts to it with `POST /contact-groups/:groupId/contacts`.",
    security: [{ bearerAuth: [] }],
    responses: {
      201: { description: "Contact group created", content: groupContent },
      400: { description: "Invalid request body", content: errorContent },
      409: nameTakenResponse,
      ...commonResponses,
    },
  }),
  validator("json", createContactGroupInputSchema, validationHook),
  async (c) => {
    const { name } = c.req.valid("json");
    const { spaceId, spaceOwnerId } = c.get("apiAuth");

    const groupId = await runEffect(
      createContactGroup({ spaceId, userId: spaceOwnerId, name }).pipe(
        Effect.map(({ group }) => group.id),
        Effect.catchTags({
          ContactGroupNameTakenError: () => Effect.succeed(null),
          // The owner can't leave the space.
          NotSpaceMemberError: Effect.die,
          // Only possible when the group starts with contacts.
          ContactGroupFullError: Effect.die,
        }),
      ),
    );

    if (!groupId) {
      return refuse(c, "nameTaken");
    }

    track(
      { id: spaceOwnerId, isGuest: false },
      {
        event: "contacts:group_create",
        properties: { source: "api", contact_count: 0 },
        groups: { space: spaceId },
      },
    );
    after(() => flushPostHog());

    return respondWithGroup(c, { spaceId, groupId, status: 201 });
  },
);

contactGroupRoutes.get(
  "/contact-groups/:groupId",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Contact groups"],
    summary: "Get a contact group",
    description:
      "Returns one contact group by ID. The group must be one that `GET /contact-groups` lists. To list the contacts in it, use `GET /contacts?groupId=`.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: { description: "Successful response", content: groupContent },
      404: notFoundResponse,
      ...commonResponses,
    },
  }),
  async (c) => {
    const { groupId } = c.req.param();
    const { spaceId } = c.get("apiAuth");

    return respondWithGroup(c, { spaceId, groupId });
  },
);

contactGroupRoutes.patch(
  "/contact-groups/:groupId",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Contact groups"],
    summary: "Rename a contact group",
    description:
      "Changes a contact group's `name` and responds with the group. The contacts in it are not changed.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: { description: "Contact group updated", content: groupContent },
      400: { description: "Invalid request body", content: errorContent },
      404: notFoundResponse,
      409: nameTakenResponse,
      ...commonResponses,
    },
  }),
  validator("json", updateContactGroupInputSchema, validationHook),
  async (c) => {
    const { groupId } = c.req.param();
    const { name } = c.req.valid("json");
    const { spaceId, spaceOwnerId } = c.get("apiAuth");

    const refusal = await runEffect(
      renameContactGroup({
        spaceId,
        userId: spaceOwnerId,
        id: groupId,
        name,
      }).pipe(
        Effect.as(null),
        Effect.catchTags({
          NotSpaceMemberError: Effect.die,
          ContactGroupNotFoundError: refusedAs("groupNotFound"),
          ContactGroupNameTakenError: refusedAs("nameTaken"),
        }),
      ),
    );

    return refusal
      ? refuse(c, refusal)
      : respondWithGroup(c, { spaceId, groupId });
  },
);

contactGroupRoutes.delete(
  "/contact-groups/:groupId",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Contact groups"],
    summary: "Delete a contact group",
    description:
      "Deletes a contact group by ID. The contacts in it are not deleted.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Contact group deleted",
        content: {
          "application/json": {
            schema: resolver(deleteContactGroupSuccessResponseSchema),
          },
        },
      },
      404: notFoundResponse,
      ...commonResponses,
    },
  }),
  async (c) => {
    const { groupId } = c.req.param();
    const { spaceId, spaceOwnerId } = c.get("apiAuth");

    const refusal = await runEffect(
      deleteContactGroup({ spaceId, userId: spaceOwnerId, id: groupId }).pipe(
        Effect.as(null),
        Effect.catchTags({
          NotSpaceMemberError: Effect.die,
          ContactGroupNotFoundError: refusedAs("groupNotFound"),
        }),
      ),
    );

    if (refusal) {
      return refuse(c, refusal);
    }

    return c.json(
      deleteContactGroupSuccessResponseSchema.parse({
        data: { id: groupId, deleted: true },
      }),
    );
  },
);

contactGroupRoutes.post(
  "/contact-groups/:groupId/contacts",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Contact groups"],
    summary: "Add contacts to a group",
    description: `Adds up to ${CONTACT_GROUP_MAX_CONTACTS} existing contacts to a group and responds with the group. All of them are added or none: the request fails with \`UNKNOWN_CONTACT\` when an id is not one of the contacts \`GET /contacts\` lists, and with \`CONTACT_GROUP_FULL\` when the group would have more than ${CONTACT_GROUP_MAX_CONTACTS} contacts. Contacts already in the group stay in it, so the request can be repeated.`,
    security: [{ bearerAuth: [] }],
    responses: {
      200: { description: "Contacts added", content: groupContent },
      400: {
        description:
          "Invalid request body (`VALIDATION_ERROR`), or an id that is not one of the contacts (`UNKNOWN_CONTACT`)",
        content: errorContent,
      },
      404: notFoundResponse,
      409: {
        description: `The group would have more than ${CONTACT_GROUP_MAX_CONTACTS} contacts (\`CONTACT_GROUP_FULL\`)`,
        content: errorContent,
      },
      ...commonResponses,
    },
  }),
  validator("json", addContactsToGroupInputSchema, validationHook),
  async (c) => {
    const { groupId } = c.req.param();
    const { contactIds } = c.req.valid("json");
    const { spaceId, spaceOwnerId } = c.get("apiAuth");

    const refusal = await runEffect(
      addContactsToGroupById({
        spaceId,
        userId: spaceOwnerId,
        groupId,
        contactIds,
      }).pipe(
        Effect.as(null),
        Effect.catchTags({
          NotSpaceMemberError: Effect.die,
          ContactGroupNotFoundError: refusedAs("groupNotFound"),
          UnknownContactError: refusedAs("unknownContact"),
          ContactGroupFullError: refusedAs("groupFull"),
        }),
      ),
    );

    return refusal
      ? refuse(c, refusal)
      : respondWithGroup(c, { spaceId, groupId });
  },
);

contactGroupRoutes.delete(
  "/contact-groups/:groupId/contacts/:contactId",
  spaceApiKeyAuth,
  rateLimit,
  describeRoute({
    tags: ["Contact groups"],
    summary: "Remove a contact from a group",
    description:
      "Takes one contact out of a group and responds with the group. The contact is not deleted and stays in its other groups.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: { description: "Contact removed", content: groupContent },
      404: {
        description:
          "Contact group not found (`CONTACT_GROUP_NOT_FOUND`), or the contact is not in the group (`CONTACT_NOT_FOUND`)",
        content: errorContent,
      },
      ...commonResponses,
    },
  }),
  async (c) => {
    const { groupId, contactId } = c.req.param();
    const { spaceId, spaceOwnerId } = c.get("apiAuth");

    const refusal = await runEffect(
      removeContactFromGroup({
        spaceId,
        userId: spaceOwnerId,
        groupId,
        contactId,
      }).pipe(
        Effect.as(null),
        Effect.catchTags({
          NotSpaceMemberError: Effect.die,
          ContactGroupNotFoundError: refusedAs("groupNotFound"),
          ContactNotInGroupError: refusedAs("contactNotInGroup"),
        }),
      ),
    );

    return refusal
      ? refuse(c, refusal)
      : respondWithGroup(c, { spaceId, groupId });
  },
);
