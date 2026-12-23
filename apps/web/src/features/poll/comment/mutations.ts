import "server-only";

import { Data, Effect } from "effect";
import { MAX_COMMENT_AUTHOR_NAME_LENGTH } from "@/features/poll/constants";
import { revalidatePollPages } from "@/features/poll/mutations";
import type { ResultsVisibility } from "@/features/poll/schema";
import { getResultsVisibility } from "@/features/poll/utils";
import { query, transaction, txQuery } from "@/lib/effect/db";

type CommentRefusal = "notFound" | "disabled";

/**
 * The poll no longer accepts comments. The page that sent this is stale, so
 * the caller renders the reason. Failing with it rolls the transaction back.
 */
export class CommentRefusedError extends Data.TaggedError(
  "CommentRefusedError",
)<{ reason: CommentRefusal }> {}

export const addComment = Effect.fn("poll.comment.addComment")(
  function* ({
    pollId,
    userId,
    isGuest,
    authorName,
    content,
  }: {
    pollId: string;
    userId: string;
    isGuest: boolean;
    authorName: string;
    content: string;
  }) {
    const poll = yield* query((db) =>
      db.poll.findUnique({
        where: { id: pollId },
        select: {
          user: { select: { banned: true } },
          space: { select: { owner: { select: { banned: true } } } },
        },
      }),
    );

    // A poll whose creator or space owner was banned never accepts comments.
    // Bans live on the user rows, so they are checked outside the lock below.
    if (!poll || poll.user?.banned || poll.space?.owner.banned) {
      return yield* new CommentRefusedError({ reason: "notFound" });
    }

    let name = authorName;

    if (!isGuest) {
      const user = yield* query((db) =>
        db.user.findUniqueOrThrow({
          where: { id: userId },
          select: { name: true },
        }),
      );

      // Stored names (e.g. from OAuth sign-up) aren't guaranteed to satisfy
      // the schema cap, so bound them here too.
      name = user.name.trim().slice(0, MAX_COMMENT_AUTHOR_NAME_LENGTH);
    }

    const comment = yield* transaction(
      Effect.gen(function* () {
        // Locked so the host's delete or comments-off transition, which
        // updates the same row, cannot commit between this check and the
        // insert.
        const [lockedPoll] = yield* txQuery(
          (tx) => tx.$queryRaw<
            {
              deleted: boolean;
              disable_comments: boolean;
              hide_scores: boolean;
              results_visibility: ResultsVisibility;
            }[]
          >`
            SELECT deleted, disable_comments, hide_scores, results_visibility
            FROM polls WHERE id = ${pollId} FOR UPDATE
          `,
        );

        if (!lockedPoll || lockedPoll.deleted) {
          return yield* new CommentRefusedError({ reason: "notFound" });
        }

        // The comment UI is hidden when the host turns comments off, but
        // the setting is only real if the mutation enforces it too.
        if (
          lockedPoll.disable_comments ||
          getResultsVisibility({
            hideScores: lockedPoll.hide_scores,
            resultsVisibility: lockedPoll.results_visibility,
          }) === "never"
        ) {
          return yield* new CommentRefusedError({ reason: "disabled" });
        }

        return yield* txQuery((tx) =>
          tx.comment.create({
            data: {
              content,
              pollId,
              authorName: name,
              userId,
            },
            select: {
              id: true,
              content: true,
              authorName: true,
              poll: { select: { id: true, title: true } },
            },
          }),
        );
      }),
    );

    yield* revalidatePollPages();

    return comment;
  },
  // The page that sent a refused comment is stale, so show it the poll as it
  // is now.
  Effect.tapErrorTag("CommentRefusedError", () => revalidatePollPages()),
);

export const deleteComment = Effect.fn("poll.comment.deleteComment")(
  function* ({ commentId }: { commentId: string }) {
    yield* query((db) => db.comment.delete({ where: { id: commentId } }));
    yield* revalidatePollPages();
  },
);
