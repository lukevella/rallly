import "server-only";

import { cache } from "react";
import { listParticipantIdsByToken } from "@/features/poll/data";
import { loadManagedPoll } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { getSession } from "@/lib/auth";
import {
  getBallotSource,
  getFreeEmailInviteUsageCount,
  getPendingPollInvitee,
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
    const [source, session, linkedResponseIds] = await Promise.all([
      getBallotSource({ pollId }),
      getSession(),
      token ? listParticipantIdsByToken({ pollId, token }) : [],
    ]);

    if (!source) {
      return null;
    }

    return projectBallot({
      source,
      viewer: { userId: session?.user.id ?? null, linkedResponseIds },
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
