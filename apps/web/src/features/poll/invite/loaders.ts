import "server-only";

import * as Sentry from "@sentry/nextjs";
import { cache } from "react";
import { listParticipantIdsByToken } from "@/features/poll/data";
import { loadManagedPoll, loadPollDetails } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { getSession } from "@/lib/auth";
import {
  getFreeEmailInviteUsageCount,
  getPendingPollInvitee,
  listBallotResponses,
  listOwnResponseNotes,
  listPollInvites,
} from "./data";
import {
  getEmailInviteLimit,
  projectBallot,
  toEmailInviteUsage,
} from "./utils";

/**
 * The invite ballot as the current viewer may see it. The shared read is
 * viewer independent; who is looking (session, emailed link token) is
 * resolved here, outside anything that will be cached.
 */
export const loadInviteBallot = cache(
  async (pollId: string, token?: string) => {
    const [poll, responses, session, linkedResponseIds] = await Promise.all([
      loadPollDetails(pollId),
      listBallotResponses({ pollId }),
      getSession(),
      token ? listParticipantIdsByToken({ pollId, token }) : [],
    ]);

    if (!poll) {
      return null;
    }

    const userId = session?.user.id ?? null;
    // Notes are extra: if they can't be read, the ballot still loads without them.
    const notes = await listOwnResponseNotes({
      pollId,
      userId,
      participantIds: linkedResponseIds,
    }).catch((error) => {
      Sentry.captureException(error);
      return {};
    });

    return projectBallot({
      source: {
        pollId: poll.id,
        status: poll.status,
        displayTimeZone: poll.displayTimeZone,
        floating: poll.floating,
        hideParticipants: poll.hideParticipants,
        hideScores: poll.hideScores,
        allowTentativeVotes: poll.allowTentativeVotes,
        requireParticipantEmail: poll.requireParticipantEmail,
        options: poll.options,
        responses,
      },
      viewer: { userId, linkedResponseIds, notes },
    });
  },
);

/** The poll's live email invites, for its host. */
export const loadPollInvites = cache(async (pollId: string) => {
  await loadManagedPoll(pollId);
  return listPollInvites({ pollId });
});

/** Who the emailed link was sent to, so their details start filled in. */
export const loadOptionalInvitee = cache(
  async (pollId: string, token?: string) =>
    token ? getPendingPollInvitee({ pollId, token }) : null,
);

/**
 * Email invites left to the active space, from the allowance it shares with
 * its owner's other free spaces. Null when there is no limit (Pro,
 * self-hosted), which skips the read.
 */
export const loadEmailInviteUsage = cache(async () => {
  const space = await loadActiveSpace();
  const limit = getEmailInviteLimit({ tier: space.tier });
  if (!limit) {
    return null;
  }
  const used = await getFreeEmailInviteUsageCount({ ownerId: space.ownerId });
  return toEmailInviteUsage({ used, limit });
});
