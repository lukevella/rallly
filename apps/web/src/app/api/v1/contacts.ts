import { Effect } from "effect";
import type { Context } from "hono";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { describeRoute, resolver, validator } from "hono-openapi";
import { after } from "next/server";
import {
  getContact,
  hasContactsAccess,
  listContactsAfter,
} from "@/features/contact/data";
import {
  createContact,
  deleteContact,
  updateContact,
} from "@/features/contact/mutations";
import { runEffect } from "@/lib/effect/run";
import { flushPostHog, track } from "@/lib/posthog";
import { apiError, validationHook } from "../middleware/api-error";
import { spaceApiKeyAuth } from "../middleware/api-key";
import { rateLimit } from "../middleware/rate-limit";
import {
  contactResponseSchema,
  createContactInputSchema,
  deleteContactSuccessResponseSchema,
  errorResponseSchema,
  listContactsQuerySchema,
  listContactsSuccessResponseSchema,
  updateContactInputSchema,
} from "./schemas";
import type { Env } from "./shared";
import {
  rateLimitExceededResponse,
  serviceUnavailableResponse,
  spaceNotProResponse,
  unauthorizedResponse,
} from "./shared";

const errorContent = {
  "application/json": { schema: resolver(errorResponseSchema) },
};

const contactContent = {
  "application/json": { schema: resolver(contactResponseSchema) },
};

const commonResponses = {
  401: unauthorizedResponse,
  403: {
    ...spaceNotProResponse,
    description:
      "The space associated with the API key does not have a Pro subscription (`SPACE_NOT_PRO`), or it has several members and collaboration is off, so contacts are not available (`CONTACTS_UNAVAILABLE`)",
  },
  429: rateLimitExceededResponse,
  503: serviceUnavailableResponse,
};

const notFoundResponse = {
  description: "Contact not found (`CONTACT_NOT_FOUND`)",
  content: errorContent,
};

const emailTakenResponse = {
  description:
    "Another contact in the space already has the address (`CONTACT_EMAIL_TAKEN`)",
  content: errorContent,
};

/**
 * Contacts are shared by the whole space, so a space whose members work
 * independently has none, through the API as in the app.
 */
const requireContacts = createMiddleware<Env>(async (c, next) => {
  if (!(await hasContactsAccess({ spaceId: c.get("apiAuth").spaceId }))) {
    return c.json(
      apiError(
        "CONTACTS_UNAVAILABLE",
        "Contacts are shared by everyone in a space. Turn on collaboration to use them in a space with several members.",
      ),
      403,
    );
  }
  await next();
});

const contactNotFound = (c: Context) =>
  c.json(
    apiError(
      "CONTACT_NOT_FOUND",
      "Contact not found or does not belong to this space.",
    ),
    404,
  );

const contactEmailTaken = (c: Context) =>
  c.json(
    apiError(
      "CONTACT_EMAIL_TAKEN",
      "Another contact in this space already has this email address.",
    ),
    409,
  );

type Contact = NonNullable<Awaited<ReturnType<typeof getContact>>>;

const toContactResponse = (contact: Contact) => ({
  id: contact.id,
  email: contact.email,
  name: contact.name,
  groups: contact.groups,
  createdAt: contact.createdAt.toISOString(),
  updatedAt: contact.updatedAt.toISOString(),
});

export const contactRoutes = new Hono<Env>();

contactRoutes.get(
  "/contacts",
  spaceApiKeyAuth,
  rateLimit,
  requireContacts,
  describeRoute({
    tags: ["Contacts"],
    summary: "List contacts",
    description: [
      "Lists the contacts in the space associated with the API key. The order is stable but not alphabetical, so reading every page returns each contact once, even when contacts are edited or deleted in between.",
      "",
      "Use `email` to look up one person by address, and `groupId` to list the contacts in a group. Results are paginated with a cursor: pass the `nextCursor` value from the previous response to fetch the next page.",
    ].join("\n"),
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Successful response",
        content: {
          "application/json": {
            schema: resolver(listContactsSuccessResponseSchema),
          },
        },
      },
      400: { description: "Invalid query parameters", content: errorContent },
      ...commonResponses,
    },
  }),
  validator("query", listContactsQuerySchema, validationHook),
  async (c) => {
    const { email, groupId, cursor, limit } = c.req.valid("query");
    const { spaceId } = c.get("apiAuth");

    const { contacts, nextCursor } = await listContactsAfter({
      spaceId,
      email,
      groupId,
      cursor,
      limit,
    });

    return c.json(
      listContactsSuccessResponseSchema.parse({
        data: contacts.map(toContactResponse),
        nextCursor,
      }),
    );
  },
);

contactRoutes.post(
  "/contacts",
  spaceApiKeyAuth,
  rateLimit,
  requireContacts,
  describeRoute({
    tags: ["Contacts"],
    summary: "Create a contact",
    description:
      "Adds a person to the contacts of the space associated with the API key and responds with `201 Created` and the contact. Everyone in the space can see it. An address that is already a contact is refused with `CONTACT_EMAIL_TAKEN`; find that contact with `GET /contacts?email=`.",
    security: [{ bearerAuth: [] }],
    responses: {
      201: { description: "Contact created", content: contactContent },
      400: { description: "Invalid request body", content: errorContent },
      409: emailTakenResponse,
      ...commonResponses,
    },
  }),
  validator("json", createContactInputSchema, validationHook),
  async (c) => {
    const { email, name } = c.req.valid("json");
    const { spaceId, spaceOwnerId } = c.get("apiAuth");

    const contactId = await runEffect(
      createContact({
        spaceId,
        email,
        name,
        source: "api",
        // An API key is the space's credential, not a person's, so the owner
        // stands in: no contact starts out belonging to nobody.
        createdById: spaceOwnerId,
      }).pipe(
        Effect.map((created) => created.contactId),
        Effect.catchTags({
          ContactEmailTakenError: () => Effect.succeed(null),
          // Only possible when the contact joins a group, which it doesn't.
          ContactGroupNotFoundError: Effect.die,
          ContactGroupFullError: Effect.die,
        }),
      ),
    );

    if (!contactId) {
      return contactEmailTaken(c);
    }

    track(
      { id: spaceOwnerId, isGuest: false },
      {
        event: "contacts:contact_create",
        properties: { source: "api", in_group: false },
        groups: { space: spaceId },
      },
    );
    after(() => flushPostHog());

    const contact = await getContact({ spaceId, id: contactId });
    if (!contact) {
      // Someone deleted it since.
      return contactNotFound(c);
    }

    return c.json(
      contactResponseSchema.parse({ data: toContactResponse(contact) }),
      201,
    );
  },
);

contactRoutes.get(
  "/contacts/:contactId",
  spaceApiKeyAuth,
  rateLimit,
  requireContacts,
  describeRoute({
    tags: ["Contacts"],
    summary: "Get a contact",
    description:
      "Returns one contact by ID. The contact must belong to the space associated with the API key.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: { description: "Successful response", content: contactContent },
      404: notFoundResponse,
      ...commonResponses,
    },
  }),
  async (c) => {
    const { contactId } = c.req.param();
    const { spaceId } = c.get("apiAuth");

    const contact = await getContact({ spaceId, id: contactId });
    if (!contact) {
      return contactNotFound(c);
    }

    return c.json(
      contactResponseSchema.parse({ data: toContactResponse(contact) }),
    );
  },
);

contactRoutes.patch(
  "/contacts/:contactId",
  spaceApiKeyAuth,
  rateLimit,
  requireContacts,
  describeRoute({
    tags: ["Contacts"],
    summary: "Update a contact",
    description:
      "Changes a contact's `email`, `name` or both, and responds with the whole contact. A field you leave out keeps its value. Invites already sent to the contact are not changed.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: { description: "Contact updated", content: contactContent },
      400: { description: "Invalid request body", content: errorContent },
      404: notFoundResponse,
      409: emailTakenResponse,
      ...commonResponses,
    },
  }),
  validator("json", updateContactInputSchema, validationHook),
  async (c) => {
    const { contactId } = c.req.param();
    const { email, name } = c.req.valid("json");
    const { spaceId } = c.get("apiAuth");

    const outcome = await runEffect(
      updateContact({ spaceId, id: contactId, email, name }).pipe(
        Effect.as("updated" as const),
        Effect.catchTags({
          ContactNotFoundError: () => Effect.succeed("notFound" as const),
          ContactEmailTakenError: () => Effect.succeed("emailTaken" as const),
        }),
      ),
    );

    if (outcome === "emailTaken") {
      return contactEmailTaken(c);
    }

    const contact =
      outcome === "updated"
        ? await getContact({ spaceId, id: contactId })
        : null;
    if (!contact) {
      return contactNotFound(c);
    }

    return c.json(
      contactResponseSchema.parse({ data: toContactResponse(contact) }),
    );
  },
);

contactRoutes.delete(
  "/contacts/:contactId",
  spaceApiKeyAuth,
  rateLimit,
  requireContacts,
  describeRoute({
    tags: ["Contacts"],
    summary: "Delete a contact",
    description:
      "Deletes a contact by ID and removes it from its groups. Polls the person was invited to and responses they have given are not changed.",
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description: "Contact deleted",
        content: {
          "application/json": {
            schema: resolver(deleteContactSuccessResponseSchema),
          },
        },
      },
      404: notFoundResponse,
      ...commonResponses,
    },
  }),
  async (c) => {
    const { contactId } = c.req.param();
    const { spaceId } = c.get("apiAuth");

    const deleted = await runEffect(
      deleteContact({ spaceId, id: contactId }).pipe(
        Effect.as(true),
        Effect.catchTag("ContactNotFoundError", () => Effect.succeed(false)),
      ),
    );

    if (!deleted) {
      return contactNotFound(c);
    }

    return c.json(
      deleteContactSuccessResponseSchema.parse({
        data: { id: contactId, deleted: true },
      }),
    );
  },
);
