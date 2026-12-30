import "server-only";

import { Effect } from "effect";
import { txQuery } from "@/lib/effect/db";
import { numberGroupName } from "./utils";

// Moves contacts and groups between members as spaces and memberships change.
// Not part of the contact feature because space needs it, and contact imports
// space.
//
// Contacts and groups without a creator are the space's: everyone's while it is
// shared, and the owner's while it isn't. A shared space has no others. In one
// that isn't, a member has one contact per address and one group per name, and
// a group only has contacts of the member it belongs to.

/**
 * Locks a space's contacts and groups until the transaction ends. Every write
 * to them takes this lock first, because no index can say that an address is
 * unique among all members of a shared space, and because the space may stop
 * or start being shared at any time. Returns the space as it is under the lock.
 */
export const lockSpaceContacts = Effect.fn(
  "contactOwnership.lockSpaceContacts",
)(function* ({ spaceId }: { spaceId: string }) {
  // Doesn't block inserts that only reference the space, such as new polls.
  yield* txQuery(
    (tx) =>
      tx.$queryRaw`SELECT id FROM spaces WHERE id = ${spaceId} FOR NO KEY UPDATE`,
  );
  return yield* txQuery((tx) =>
    tx.space.findUniqueOrThrow({
      where: { id: spaceId },
      select: { ownerId: true, shared: true },
    }),
  );
});

/**
 * Gives one member's contacts and groups to another. A contact the recipient
 * already has is kept as they have it, and joins the groups of the one it
 * replaces.
 */
const moveContacts = Effect.fnUntraced(function* ({
  spaceId,
  fromUserId,
  toUserId,
}: {
  spaceId: string;
  /** Null for those without a creator. */
  fromUserId: string | null;
  toUserId: string;
}) {
  if (fromUserId === toUserId) {
    return;
  }

  yield* txQuery(
    (tx) => tx.$executeRaw`
      INSERT INTO contact_group_members (group_id, contact_id)
      SELECT m.group_id, kept.id
      FROM contacts moved
      JOIN contacts kept
        ON kept.space_id = moved.space_id
        AND kept.email = moved.email
        AND kept.created_by_id = ${toUserId}
      JOIN contact_group_members m ON m.contact_id = moved.id
      WHERE moved.space_id = ${spaceId}
        AND moved.created_by_id IS NOT DISTINCT FROM ${fromUserId}::text
      ON CONFLICT DO NOTHING
    `,
  );
  yield* txQuery(
    (tx) => tx.$executeRaw`
      DELETE FROM contacts moved
      USING contacts kept
      WHERE moved.space_id = ${spaceId}
        AND moved.created_by_id IS NOT DISTINCT FROM ${fromUserId}::text
        AND kept.space_id = moved.space_id
        AND kept.email = moved.email
        AND kept.created_by_id = ${toUserId}
    `,
  );
  // Raw, because updated_at says when the name or address changed.
  yield* txQuery(
    (tx) => tx.$executeRaw`
      UPDATE contacts SET created_by_id = ${toUserId}
      WHERE space_id = ${spaceId}
        AND created_by_id IS NOT DISTINCT FROM ${fromUserId}::text
    `,
  );

  const groups = yield* txQuery((tx) =>
    tx.contactGroup.findMany({
      where: {
        spaceId,
        OR: [{ createdById: fromUserId }, { createdById: toUserId }],
      },
      select: { id: true, name: true, createdById: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  );
  const moving = groups.filter((group) => group.createdById === fromUserId);
  const names = groups
    .filter((group) => group.createdById === toUserId)
    .map(({ name }) => name);
  for (const group of moving) {
    // Also avoids the names of groups still to move, which keep theirs.
    const others = moving
      .filter(({ id }) => id !== group.id)
      .map((other) => other.name);
    const name = names.some(
      (taken) => taken.toLowerCase() === group.name.toLowerCase(),
    )
      ? numberGroupName(group.name, [...names, ...others])
      : group.name;
    names.push(name);
    yield* txQuery((tx) =>
      tx.contactGroup.update({
        where: { id: group.id },
        data: { name, createdById: toUserId },
      }),
    );
  }
});

/** Gives a member who is leaving's contacts and groups to another member. */
export const reassignMemberContacts = Effect.fn(
  "contactOwnership.reassignMemberContacts",
)(function* ({
  spaceId,
  fromUserId,
  toUserId,
}: {
  spaceId: string;
  fromUserId: string;
  toUserId: string;
}) {
  const { ownerId } = yield* lockSpaceContacts({ spaceId });
  if (toUserId === ownerId) {
    // Those without a creator are the owner's already, so they clash too.
    yield* moveContacts({ spaceId, fromUserId: null, toUserId });
  }
  yield* moveContacts({ spaceId, fromUserId, toUserId });
});

/** Deletes a member's contacts and groups in a space. */
export const deleteMemberContacts = Effect.fn(
  "contactOwnership.deleteMemberContacts",
)(function* ({ spaceId, userId }: { spaceId: string; userId: string }) {
  yield* lockSpaceContacts({ spaceId });
  yield* txQuery((tx) =>
    tx.contactGroup.deleteMany({ where: { spaceId, createdById: userId } }),
  );
  yield* txQuery((tx) =>
    tx.contact.deleteMany({ where: { spaceId, createdById: userId } }),
  );
});

/**
 * Makes one address book of the members' own, for a space that starts being
 * shared. It is the space's, so it stays when members go, and is the owner's
 * if the space stops being shared. Of the contacts with the same address the oldest stays, in the groups
 * of all of them. Groups all stay, so none grows past its limit; one whose name
 * an older group has is numbered.
 */
export const mergeMemberContacts = Effect.fn(
  "contactOwnership.mergeMemberContacts",
)(function* ({ spaceId }: { spaceId: string }) {
  yield* lockSpaceContacts({ spaceId });

  yield* txQuery(
    (tx) => tx.$executeRaw`
      WITH ranked AS (
        SELECT id, first_value(id) OVER (
          PARTITION BY email ORDER BY created_at, id
        ) AS kept_id
        FROM contacts
        WHERE space_id = ${spaceId}
      )
      INSERT INTO contact_group_members (group_id, contact_id)
      SELECT m.group_id, ranked.kept_id
      FROM ranked
      JOIN contact_group_members m ON m.contact_id = ranked.id
      WHERE ranked.id <> ranked.kept_id
      ON CONFLICT DO NOTHING
    `,
  );
  yield* txQuery(
    (tx) => tx.$executeRaw`
      WITH ranked AS (
        SELECT id, first_value(id) OVER (
          PARTITION BY email ORDER BY created_at, id
        ) AS kept_id
        FROM contacts
        WHERE space_id = ${spaceId}
      )
      DELETE FROM contacts USING ranked
      WHERE contacts.id = ranked.id AND ranked.id <> ranked.kept_id
    `,
  );

  const groups = yield* txQuery((tx) =>
    tx.contactGroup.findMany({
      where: { spaceId },
      select: { id: true, name: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  );
  // Every name, so a number never takes the name of a group further on.
  const names = groups.map(({ name }) => name);
  const seen = new Set<string>();
  for (const group of groups) {
    const key = group.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      continue;
    }
    const name = numberGroupName(group.name, names);
    names.push(name);
    yield* txQuery((tx) =>
      tx.contactGroup.update({ where: { id: group.id }, data: { name } }),
    );
  }

  // Raw, because updated_at says when the name or address changed.
  yield* txQuery(
    (tx) => tx.$executeRaw`
      UPDATE contacts SET created_by_id = NULL
      WHERE space_id = ${spaceId} AND created_by_id IS NOT NULL
    `,
  );
  yield* txQuery(
    (tx) => tx.$executeRaw`
      UPDATE contact_groups SET created_by_id = NULL
      WHERE space_id = ${spaceId} AND created_by_id IS NOT NULL
    `,
  );
});
