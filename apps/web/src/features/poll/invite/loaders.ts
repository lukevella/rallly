import "server-only";

import { cache } from "react";
import { listParticipantIdsByToken } from "@/features/poll/data";
import { loadManagedPoll } from "@/features/poll/loaders";
import { getSession } from "@/lib/auth";
import { getBallotSource, listPollInvites } from "./data";
import { projectBallot } from "./utils";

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

/**
 * The invite ballot as someone opening the shared link sees it, for the
 * host's preview: no session or token, so none of the host's own answers, and
 * no responses, so the thumbnail shows the dates without anyone's results.
 */
export const loadInviteBallotPreview = cache(async (pollId: string) => {
  await loadManagedPoll(pollId);
  const source = await getBallotSource({ pollId });
  return source
    ? projectBallot({
        source: { ...source, responses: [] },
        viewer: { userId: null, linkedResponseIds: [] },
      })
    : null;
});

/** The poll's live email invites, for its host. */
export const loadPollInvites = cache(async (pollId: string) => {
  await loadManagedPoll(pollId);
  return listPollInvites({ pollId });
});
