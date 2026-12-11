import "server-only";

import { cache } from "react";
import {
  canUserManagePoll,
  getGuestPollClaim,
  listPollComments,
} from "@/features/poll/data";
import { loadPollDetails } from "@/features/poll/loaders";
import { filterCommentsForViewer, normalizeEmail } from "@/features/poll/utils";
import { getActiveSpaceForUser } from "@/features/space/data";
import { loadOptionalUser } from "@/features/user/loaders";
import { getSession } from "@/lib/auth";

/**
 * The name and email a signed-in viewer's new response starts with. Null for
 * a guest or no session. Trusts the session cookie cache: these only fill
 * fields the viewer can still change.
 */
export const loadOptionalResponder = cache(async () => {
  const session = await getSession();
  const user = session?.user;

  if (!user || user.isGuest) {
    return null;
  }

  return { name: user.name, email: user.email };
});

/**
 * The poll's comments as this viewer may see them, oldest first. Empty when
 * comments are off. A poll that hides participants shows a viewer only
 * their own.
 */
export const loadVoteComments = cache(async (pollId: string) => {
  const [poll, session, canManage] = await Promise.all([
    loadPollDetails(pollId),
    getSession(),
    loadCanManagePoll(pollId),
  ]);

  if (!poll || poll.disableComments) {
    return [];
  }

  const viewerUserId = session?.user?.id ?? null;
  const comments = filterCommentsForViewer({
    comments: await listPollComments({ pollId }),
    viewerUserId,
    hideParticipants: poll.hideParticipants,
  });

  return comments.map((comment) => {
    const isOwn = viewerUserId !== null && comment.userId === viewerUserId;
    return {
      id: comment.id,
      authorName: comment.authorName,
      content: comment.content,
      createdAt: comment.createdAt,
      isOwn,
      canDelete: isOwn || canManage,
    };
  });
});

/**
 * Whether the viewer may manage this poll: its owner, or a member of the
 * space it belongs to when that space is shared. Returns false rather than
 * redirecting, because the invite page shows everyone the participant view
 * and only offers the host a way through to the admin page.
 */
export const loadCanManagePoll = cache(async (pollId: string) => {
  const [poll, session] = await Promise.all([
    loadPollDetails(pollId),
    getSession(),
  ]);

  const user = session?.user;
  if (!poll || !user) {
    return false;
  }

  return canUserManagePoll(user, poll);
});

/**
 * What the invite page offers this viewer for managing the poll: "manage"
 * when they can, "login" when they are the guest who created it and it has a
 * recovery email (logging in moves it to their account), "claim" when a guest owns it and they are signed in with its
 * recovery email, verified, "recover" when a guest owns it and it has a
 * recovery email they might log in with, otherwise null. Never returns the
 * email itself; the claim action re-checks against the database.
 */
export const loadOptionalInviteViewerAccess = cache(async (pollId: string) => {
  const [canManage, claim, session] = await Promise.all([
    loadCanManagePoll(pollId),
    getGuestPollClaim(pollId),
    getSession(),
  ]);

  if (canManage) {
    // Guest polls created before recovery emails keep the legacy admin page.
    return session?.user?.isGuest && claim?.recoveryEmail
      ? ("login" as const)
      : ("manage" as const);
  }

  if (!claim?.ownerIsGuest || !claim.recoveryEmail) {
    return null;
  }

  // The session snapshot has no verification state, so read the account.
  const user = await loadOptionalUser();
  if (
    user?.emailVerified &&
    normalizeEmail(user.email) === normalizeEmail(claim.recoveryEmail) &&
    // The claim moves the poll into a space; without one it cannot succeed.
    (await getActiveSpaceForUser(user.id))
  ) {
    return "claim" as const;
  }

  return "recover" as const;
});
