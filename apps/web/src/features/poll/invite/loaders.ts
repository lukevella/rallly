import "server-only";

import { cache } from "react";
import { startOfUtcMonth } from "@/features/api-keys/quota/utils";
import { listParticipantIdsByToken } from "@/features/poll/data";
import { isEmailInviteQuotaEnabled } from "@/features/poll/invite/constants";
import { loadManagedPoll } from "@/features/poll/loaders";
import { loadActiveSpace } from "@/features/space/loaders";
import { getSession } from "@/lib/auth";
import {
  getBallotSource,
  getEmailInviteUsageCount,
  getPendingPollInvitee,
  listPollInvites,
} from "./data";
import {
  getMonthlyEmailInviteLimit,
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
 * The active space's email invites this month against its allowance. Null
 * when no limit is enforced, so free, self-hosted and unenforced instances
 * skip the read.
 */
export const loadEmailInviteUsage = cache(async () => {
  const space = await loadActiveSpace();
  const limit = getMonthlyEmailInviteLimit({
    enforced: isEmailInviteQuotaEnabled,
    tier: space.tier,
    seats: space.seatCount,
  });
  if (!limit) {
    return null;
  }
  const period = startOfUtcMonth(new Date());
  const used = await getEmailInviteUsageCount({ spaceId: space.id, period });
  return toEmailInviteUsage({ used, limit, period });
});
