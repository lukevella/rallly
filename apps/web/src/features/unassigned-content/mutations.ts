import "server-only";

import { sendContentUnassignedEmail } from "@rallly/emails/templates/content-unassigned";
import { createLogger } from "@rallly/logger";
import { absoluteUrl } from "@rallly/utils/absolute-url";
import { Effect } from "effect";
import { getInstanceBranding } from "@/emails/branding";
import { queueEmails } from "@/features/email-queue/mutations";
import {
  QueuedEmailFailed,
  QueuedEmailSkipped,
} from "@/features/email-queue/service";
import { query, transaction } from "@/lib/effect/db";
import { getUnassignedContentNotice } from "./data";

// Tells a space owner about polls and events nobody is assigned to. Not part of
// the space feature because user needs it, and space imports user.

const logger = createLogger("unassigned-content");

/**
 * Queues one email per space to its owner, unless the owner is the one who
 * left the content unassigned. Call it after the change commits: the emails
 * refer to the owners, whose accounts would otherwise be locked last. The
 * content is unassigned either way, so a failure is only logged.
 */
export const queueContentUnassignedEmails = Effect.fn(
  "unassignedContent.queueContentUnassignedEmails",
)(
  function* ({ spaceIds, actorId }: { spaceIds: string[]; actorId: string }) {
    if (spaceIds.length === 0) {
      return;
    }
    const spaces = yield* query((db) =>
      db.space.findMany({
        where: { id: { in: spaceIds }, ownerId: { not: actorId } },
        select: { id: true, ownerId: true },
      }),
    );
    for (const { id, ownerId } of spaces) {
      yield* transaction(
        queueEmails({
          kind: "content_unassigned",
          userId: ownerId,
          batchId: id,
          subjectIds: [id],
        }),
      );
    }
  },
  Effect.catchTag("DatabaseError", ({ cause }) =>
    Effect.sync(() =>
      logger.error(
        { error: cause },
        "Failed to queue the email about unassigned content",
      ),
    ),
  ),
);

const failWith = (message: string) => () => new QueuedEmailFailed({ message });

/**
 * The queue handler for `content_unassigned`. The subject is the space, whose
 * content is read again now: once it is all assigned or deleted, the owner has
 * nothing to do.
 */
export const sendContentUnassigned = Effect.fn(
  "unassignedContent.sendContentUnassigned",
)(function* ({ subjectId }: { id: string; subjectId: string }) {
  const notice = yield* Effect.tryPromise({
    try: () => getUnassignedContentNotice({ spaceId: subjectId }),
    catch: failWith("Failed to load the space"),
  });
  if (!notice) {
    return yield* new QueuedEmailSkipped({ reason: "Space no longer exists" });
  }
  const { owner, pollCount, eventCount } = notice;
  if (owner.deletedAt || owner.banned) {
    return yield* new QueuedEmailSkipped({ reason: "Owner is not active" });
  }
  if (pollCount + eventCount === 0) {
    return yield* new QueuedEmailSkipped({ reason: "Nothing is unassigned" });
  }

  const branding = yield* Effect.tryPromise({
    try: () => getInstanceBranding(),
    catch: failWith("Failed to load branding"),
  });
  const sent = yield* Effect.tryPromise({
    try: () =>
      sendContentUnassignedEmail({
        to: owner.email,
        locale: owner.locale ?? "en",
        branding,
        props: {
          spaceName: notice.name,
          pollsUrl:
            pollCount > 0 ? absoluteUrl("/polls?member=unassigned") : undefined,
          eventsUrl:
            eventCount > 0
              ? absoluteUrl("/events?member=unassigned")
              : undefined,
        },
      }),
    catch: failWith("Failed to send the email about unassigned content"),
  });
  // The mailer logs and swallows transport failures.
  if (!sent) {
    return yield* new QueuedEmailFailed({ message: "Transport failed" });
  }
});
