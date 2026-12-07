import "server-only";

import { Prisma, prisma } from "@rallly/database";
import { createLogger } from "@rallly/logger";
import { Effect } from "effect";
import { fromPrisma } from "@/lib/effect/db";
import { contactsWhere } from "./data";
import type { DeleteContactsInput } from "./schema";
import type { ContactSource } from "./types";

const logger = createLogger("contact/mutations");

function isUniqueViolation(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
  );
}

export async function createContact({
  spaceId,
  email,
  name,
  source,
  createdById,
}: {
  spaceId: string;
  email: string;
  name: string | null;
  source: ContactSource;
  createdById: string | null;
}) {
  try {
    // The unique (spaceId, email) index makes this atomic: a concurrent
    // duplicate fails instead of racing past an existence check.
    const contact = await prisma.contact.create({
      data: { spaceId, email, name, source, createdById },
      select: { id: true },
    });
    return { ok: true, contactId: contact.id } as const;
  } catch (e) {
    if (isUniqueViolation(e)) {
      return { ok: false, reason: "email_taken" } as const;
    }
    throw e;
  }
}

export async function updateContact({
  spaceId,
  id,
  email,
  name,
}: {
  spaceId: string;
  id: string;
  email: string;
  name: string | null;
}) {
  try {
    // Scoped by space in the where clause, so an id from another space
    // updates nothing.
    const { count } = await prisma.contact.updateMany({
      where: { id, spaceId },
      data: { email, name },
    });
    if (count === 0) {
      return { ok: false, reason: "not_found" } as const;
    }
    return { ok: true } as const;
  } catch (e) {
    if (isUniqueViolation(e)) {
      return { ok: false, reason: "email_taken" } as const;
    }
    throw e;
  }
}

export async function deleteContact({
  spaceId,
  id,
}: {
  spaceId: string;
  id: string;
}) {
  const { count } = await prisma.contact.deleteMany({
    where: { id, spaceId },
  });
  if (count === 0) {
    return { ok: false, reason: "not_found" } as const;
  }
  return { ok: true } as const;
}

/** Deletes ticked contacts, or everything matching a search and filter. */
export async function deleteContacts({
  spaceId,
  selection,
}: {
  spaceId: string;
  selection: DeleteContactsInput;
}) {
  const { count } = await prisma.contact.deleteMany({
    where:
      selection.mode === "some"
        ? { spaceId, id: { in: selection.ids } }
        : {
            ...contactsWhere({
              spaceId,
              query: selection.query,
              source: selection.source === "all" ? undefined : selection.source,
            }),
            id: { notIn: selection.excludedIds },
            // A contact added since the list was read was never counted in
            // the confirmation, so it stays.
            createdAt: { lte: selection.asOf },
          },
  });
  return { count };
}

/**
 * Saves an invitee as a contact. An existing contact keeps its source and
 * creator, and gains the name only if it had none, so an automatic add never
 * overwrites what someone typed. Writes are not gated by `canUseContacts`:
 * that gate only hides contacts, so invitees are never lost while it applies.
 * Best effort: a database failure is logged, never raised, so the error
 * channel is `never` and a contact can never fail the invite that made it.
 */
export const addContactFromInvite = Effect.fn("contact.addContactFromInvite")(
  function* ({
    spaceId,
    email,
    name,
    createdById,
  }: {
    spaceId: string;
    email: string;
    name: string | null;
    createdById: string;
  }) {
    const trimmedName = name?.trim() || null;
    yield* fromPrisma(() =>
      prisma.contact.createMany({
        data: [
          { spaceId, email, name: trimmedName, source: "invite", createdById },
        ],
        skipDuplicates: true,
      }),
    );
    if (trimmedName) {
      yield* fromPrisma(() =>
        prisma.contact.updateMany({
          where: { spaceId, email, name: null },
          data: { name: trimmedName },
        }),
      );
    }
  },
  (effect, { spaceId }) =>
    effect.pipe(
      Effect.catchTags({
        DatabaseError: (error) =>
          Effect.sync(() => {
            logger.error(
              { error: error.cause, spaceId },
              "Failed to save invitee as a contact",
            );
          }),
      }),
    ),
);
