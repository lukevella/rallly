"use server";

import { sendNewParticipantEmail } from "@rallly/emails/templates/new-participant";
import { sendNewParticipantConfirmationEmail } from "@rallly/emails/templates/new-participant-confirmation";
import { sendResponseEditLinksEmail } from "@rallly/emails/templates/response-edit-links";
import { createLogger } from "@rallly/logger";
import { absoluteUrl, shareUrl } from "@rallly/utils/absolute-url";
import { Effect } from "effect";
import { refresh } from "next/cache";
import { after } from "next/server";
import { getInstanceBranding, getSpaceBranding } from "@/emails/branding";
import { sendsParticipantEmail } from "@/emails/participants";
import { env } from "@/env";
import { resolveSpaceTier } from "@/features/billing/utils";
import { removePersonFromContactGroup } from "@/features/contact/group/mutations";
import {
  addPersonToContactGroup,
  createContact,
  createContactGroupWithPerson,
} from "@/features/contact/mutations";
import {
  CONTACT_NAME_MAX_LENGTH,
  contactEmailSchema,
} from "@/features/contact/schema";
import { chargeEmailBudget } from "@/features/email-budget/mutations";
import { EmailBudgetStore } from "@/features/email-budget/service";
import { getNotificationRecipient } from "@/features/notifications/data";
import { createUnsubscribeToken } from "@/features/notifications/utils";
import {
  getParticipant,
  getResponsesByEmail,
  hasPollAdminAccess,
  listParticipantIdsByToken,
} from "@/features/poll/data";
import { getPollInvitePath } from "@/features/poll/invite/utils";
import { revalidatePollPages } from "@/features/poll/mutations";
import type { ParticipantWriteRefusedError } from "@/features/poll/participant/mutations";
import {
  addParticipant,
  deleteParticipant,
  recordEditLinkRequests,
  renameParticipant,
  updateParticipantVotes,
} from "@/features/poll/participant/mutations";
import {
  addParticipantSchema,
  addParticipantToContactsSchema,
  createParticipantContactGroupSchema,
  deleteParticipantSchema,
  participantContactGroupSchema,
  renameParticipantSchema,
  requestResponseEditLinksSchema,
  updateParticipantVotesSchema,
} from "@/features/poll/participant/schema";
import { getActiveSpaceForUser } from "@/features/space/data";
import { getLocale } from "@/i18n/server/get-locale";
import type { Database, DatabaseError } from "@/lib/effect/db";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { flushPostHog, track, trackSystemEvent } from "@/lib/posthog";
import { createRateLimitGuard, createRatelimit } from "@/lib/rate-limit";
import {
  anyUserActionClient,
  authActionClient,
  createRateLimitMiddleware,
  optionalUserActionClient,
} from "@/lib/safe-action/server";

const logger = createLogger("participants");

// Guest sessions are free to mint, so a per-user limit would reset with a new
// session, and it would also refuse a host entering responses for others.
// The per-IP and per-poll limits hold regardless of session.
// The IP limit is loose because offices, schools and mobile carriers put many
// people behind one address. The largest poll in 90 days took 295 responses
// in total, p99 is 23, so the per-poll cap does not touch real use.
const pollResponseGuard = createRateLimitGuard(200, "1 h");

type Actor = { id: string; isGuest: boolean };

// A refused write is an outcome the client renders: the poll closed, filled
// up or lost the response since the page loaded.
const refused = ({ reason }: ParticipantWriteRefusedError) =>
  Effect.succeed({ ok: false as const, reason });

const edited = (
  self: Effect.Effect<
    void,
    ParticipantWriteRefusedError | DatabaseError,
    Database
  >,
) =>
  self.pipe(
    Effect.as({ ok: true as const }),
    Effect.catchTag("ParticipantWriteRefusedError", refused),
  );

/**
 * Proves the caller may edit a response. Two proofs are accepted: the token
 * from the emailed link, which names the response itself, and a session that
 * owns the response or administers its poll. Admin access is bound to the
 * session only, so a link never unlocks other people's responses.
 *
 * A poll that is no longer open accepts no edits from anyone, admins
 * included — the same rule `canEditParticipant` applies in the client. The
 * lifecycle check comes first: whether the voting window has closed does not
 * depend on who is asking.
 *
 * The returned actor is for attribution (activity log, analytics): the
 * session when there is one, otherwise the user the response was created
 * under, who was a guest at the time.
 */
async function authorizeParticipantEdit({
  participantId,
  token,
  user,
}: {
  participantId: string;
  token: string | undefined;
  user: Actor | null;
}) {
  const participant = await getParticipant({ participantId });

  if (!participant || participant.poll.deleted) {
    throw new AppError({
      code: "NOT_FOUND",
      message: "Participant not found",
    });
  }

  if (participant.poll.status !== "open") {
    // The page that sent this still shows the poll as open.
    await runEffect(revalidatePollPages());
    return { ok: false as const, reason: "closed" as const };
  }

  const isOwnResponse = !!user && participant.userId === user.id;
  // Someone else's response edited through poll admin access. A host
  // editing their own response counts as a participant.
  const isHost =
    !!user &&
    !isOwnResponse &&
    (await hasPollAdminAccess(participant.pollId, user.id));
  const ownedBySession = isOwnResponse || isHost;

  const ownedByLink =
    !ownedBySession && token
      ? (
          await listParticipantIdsByToken({ pollId: participant.pollId, token })
        ).includes(participant.id)
      : false;

  if (!ownedBySession && !ownedByLink) {
    if (!user) {
      // The page only offers edits to a viewer it recognised, so they have
      // signed out since it loaded.
      throw new AppError({
        code: "UNAUTHORIZED",
        message: "Sign in or use an edit link to modify this participant",
      });
    }

    throw new AppError({
      code: "FORBIDDEN",
      message: "You are not allowed to modify this participant",
    });
  }

  const actor: Actor | null =
    user ??
    (participant.userId ? { id: participant.userId, isGuest: true } : null);

  return {
    ok: true as const,
    participant,
    actor,
    actorRole: isHost ? ("host" as const) : ("participant" as const),
  };
}

async function sendNewResponseNotificationEmail({
  pollId,
  pollTitle,
  participantName,
  participantEmail,
  note,
  excludeUserId,
}: {
  pollId: string;
  pollTitle: string;
  participantName: string;
  participantEmail: string | null;
  note: string | null;
  excludeUserId: string;
}) {
  try {
    const result = await getNotificationRecipient({
      pollId,
      type: "poll.response.submitted",
      excludeUserId,
    });

    if (!result.ok) {
      logger.info(
        { pollId, reason: result.reason },
        "Skipped new response notification email",
      );
      trackSystemEvent({
        event: "poll_notification:email_skip",
        properties: {
          poll_id: pollId,
          type: "poll.response.submitted",
          reason: result.reason,
        },
      });
      await flushPostHog();
      return;
    }

    const { recipient } = result;

    const unsubscribeToken = createUnsubscribeToken({
      target: { kind: "poll", pollId, userId: recipient.id },
      secret: env.SECRET_PASSWORD,
    });

    await sendNewParticipantEmail({
      to: recipient.email,
      locale: recipient.locale ?? undefined,
      branding: await getInstanceBranding(),
      replyTo: participantEmail ?? undefined,
      listUnsubscribeUrl: absoluteUrl(`/api/unsubscribe/${unsubscribeToken}`),
      props: {
        participantName,
        note: note ?? undefined,
        canReply: !!participantEmail,
        pollUrl: absoluteUrl(`/polls/${pollId}`),
        unsubscribeUrl: absoluteUrl(`/unsubscribe/${unsubscribeToken}`),
        disableNotificationsUrl: absoluteUrl("/settings/notifications"),
        title: pollTitle,
      },
    });
  } catch (err) {
    logger.error(
      { error: err, pollId },
      "Failed to send new response notification email",
    );
  }
}

export const addParticipantAction = anyUserActionClient
  .metadata({ actionName: "add_participant" })
  .use(createRateLimitMiddleware({ requests: 60, duration: "1 m", by: "ip" }))
  .inputSchema(addParticipantSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, votes, name, email, note, timeZone, token } = parsedInput;

    ctx.event.pollId = pollId;
    await pollResponseGuard(`add_participant:poll:${pollId}`, ctx.event);
    const locale = await getLocale();

    const result = await runEffect(
      addParticipant({
        pollId,
        userId: ctx.user.id,
        locale,
        name,
        email,
        note,
        timeZone,
        token,
        votes,
      }).pipe(
        Effect.map((added) => ({ ok: true as const, ...added })),
        Effect.catchTag("ParticipantWriteRefusedError", refused),
      ),
    );

    if (!result.ok) {
      return result;
    }

    const { participant, poll, editToken, viaInvite, totalResponses } = result;

    if (email && sendsParticipantEmail("response_confirmation", poll.space)) {
      after(async () => {
        // Sent to an address the responder typed, so it is charged to the
        // poll owner: a host cannot use their poll to mail strangers.
        const { allowed } = await runEffect(
          chargeEmailBudget({
            ownerId: poll.userId,
            tier: resolveSpaceTier(poll.space?.tier ?? "hobby"),
            pollId: poll.id,
            kind: "participant_confirmation",
            recipients: 1,
          }).pipe(Effect.provide(EmailBudgetStore.layer)),
        );
        if (allowed === 0) {
          return;
        }
        await sendNewParticipantConfirmationEmail({
          to: email,
          locale,
          branding: poll.space
            ? await getSpaceBranding(poll.space)
            : await getInstanceBranding(),
          props: {
            title: poll.title,
            editSubmissionUrl: shareUrl(
              getPollInvitePath({ pollId: poll.id, token: editToken }),
            ),
          },
        });
      });
    }

    after(() =>
      sendNewResponseNotificationEmail({
        pollId,
        pollTitle: poll.title,
        participantName: participant.name,
        participantEmail: participant.email,
        note: participant.note,
        excludeUserId: ctx.user.id,
      }),
    );

    const voteCounts = votes.reduce(
      (acc, { type }) => {
        acc[type] += 1;
        return acc;
      },
      { yes: 0, ifNeedBe: 0, no: 0 },
    );

    track(ctx.user, {
      event: "poll_response_submit",
      properties: {
        participant_id: participant.id,
        // plain properties, not groups: guest events are personless and
        // PostHog drops group associations without person processing
        poll_id: pollId,
        space_id: poll.space?.id,
        tier: poll.space?.tier,
        has_email: !!email,
        via_invite: viaInvite,
        has_note: !!participant.note,
        note_length: participant.note?.length,
        total_responses: totalResponses,
        // Whether the tentative option is offered at all, so the counts
        // below can be read against the polls that actually had it.
        allow_tentative_votes: poll.allowTentativeVotes,
        yes_count: voteCounts.yes,
        if_need_be_count: voteCounts.ifNeedBe,
        no_count: voteCounts.no,
      },
      groups: { poll: pollId },
    });

    return { ok: true as const, participant: { id: participant.id } };
  });

export const updateParticipantVotesAction = optionalUserActionClient
  .metadata({ actionName: "update_participant_votes" })
  .use(createRateLimitMiddleware({ requests: 60, duration: "1 m", by: "ip" }))
  .inputSchema(updateParticipantVotesSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { participantId, votes, token } = parsedInput;

    const authorization = await authorizeParticipantEdit({
      participantId,
      token,
      user: ctx.user,
    });

    if (!authorization.ok) {
      return authorization;
    }

    const { participant, actor } = authorization;

    const result = await runEffect(
      updateParticipantVotes({
        participantId,
        pollId: participant.pollId,
        actorUserId: actor?.id,
        votes,
      }).pipe(edited),
    );

    if (result.ok && actor) {
      track(actor, {
        event: "poll_response_update",
        groups: { poll: participant.pollId },
      });
    }

    return result;
  });

export const renameParticipantAction = optionalUserActionClient
  .metadata({ actionName: "rename_participant" })
  .inputSchema(renameParticipantSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { participantId, name, token } = parsedInput;

    const authorization = await authorizeParticipantEdit({
      participantId,
      token,
      user: ctx.user,
    });

    if (!authorization.ok) {
      return authorization;
    }

    const { participant, actor } = authorization;

    return runEffect(
      renameParticipant({
        participantId,
        pollId: participant.pollId,
        actorUserId: actor?.id,
        name,
      }).pipe(edited),
    );
  });

export const deleteParticipantAction = optionalUserActionClient
  .metadata({ actionName: "delete_participant" })
  .inputSchema(deleteParticipantSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { participantId, token } = parsedInput;

    const authorization = await authorizeParticipantEdit({
      participantId,
      token,
      user: ctx.user,
    });

    if (!authorization.ok) {
      return authorization;
    }

    const { participant, actor, actorRole } = authorization;

    const result = await runEffect(
      deleteParticipant({
        participantId,
        pollId: participant.pollId,
        actorUserId: actor?.id,
      }).pipe(edited),
    );

    if (result.ok && actor) {
      track(actor, {
        event: "poll_response_delete",
        properties: { participant_id: participant.id, actor_role: actorRole },
        groups: { poll: participant.pollId },
      });
    }

    return result;
  });

// Anyone can type an address, so one address gets its links at most this
// often per poll. Past it the request still says the email is on its way.
const responseEditLinksLimit = createRatelimit(3, "1 h");

async function sendResponseEditLinks({
  pollId,
  email,
  locale,
}: {
  pollId: string;
  email: string;
  locale: string;
}) {
  const limited =
    responseEditLinksLimit &&
    !(
      await responseEditLinksLimit.limit(
        `response_edit_links:${pollId}:${email.toLowerCase()}`,
      )
    ).success;
  if (limited) {
    return "rate_limited";
  }

  const poll = await getResponsesByEmail({ pollId, email });
  if (!poll || poll.participants.length === 0) {
    return "no_response";
  }

  await runEffect(
    recordEditLinkRequests({
      pollId: poll.id,
      participantIds: poll.participants.map((participant) => participant.id),
    }),
  );

  // The space sends its own: the webhook tells it whose links were asked for.
  if (!sendsParticipantEmail("response_edit_links", poll.space)) {
    return "self_managed";
  }

  // Sent to an address the visitor typed, so it is charged to the poll
  // owner, as the confirmation email is.
  const { allowed } = await runEffect(
    chargeEmailBudget({
      ownerId: poll.userId,
      tier: resolveSpaceTier(poll.space?.tier ?? "hobby"),
      pollId: poll.id,
      kind: "response_edit_links",
      recipients: 1,
    }).pipe(Effect.provide(EmailBudgetStore.layer)),
  );
  if (allowed === 0) {
    return "budget_exhausted";
  }

  await sendResponseEditLinksEmail({
    to: email,
    locale,
    branding: poll.space
      ? await getSpaceBranding(poll.space)
      : await getInstanceBranding(),
    props: {
      title: poll.title,
      responses: poll.participants.map((participant) => ({
        name: participant.name,
        editUrl: shareUrl(
          getPollInvitePath({ pollId: poll.id, token: participant.token }),
        ),
      })),
    },
  });
  return "sent";
}

/**
 * Emails the edit links of every response on the poll left under an
 * address. The result is the same whether or not the address responded, and
 * the work runs after the response, so neither tells who voted.
 */
export const requestResponseEditLinksAction = optionalUserActionClient
  .metadata({ actionName: "request_response_edit_links" })
  .use(createRateLimitMiddleware({ requests: 10, duration: "10 m", by: "ip" }))
  .inputSchema(requestResponseEditLinksSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { pollId, email } = parsedInput;
    ctx.event.pollId = pollId;
    const locale = await getLocale();

    after(async () => {
      const outcome = await sendResponseEditLinks({ pollId, email, locale });
      trackSystemEvent({
        event: "poll_vote:edit_link_email_send",
        properties: { poll_id: pollId, outcome },
      });
      await flushPostHog();
    });

    return { ok: true as const };
  });

/**
 * Who a participant would be as a contact, and the space to save them in. The
 * name and address are read from the response rather than taken from the
 * caller.
 */
async function resolveParticipantContact({
  participantId,
  userId,
}: {
  participantId: string;
  userId: string;
}) {
  const [space, participant] = await Promise.all([
    getActiveSpaceForUser(userId),
    getParticipant({ participantId }),
  ]);

  if (!participant || !(await hasPollAdminAccess(participant.pollId, userId))) {
    return { ok: false, reason: "participant_not_found" } as const;
  }

  // The active space is shared by every tab, so it can change while the
  // poll is open; its participants must not land in the other space.
  if (!space || participant.poll.spaceId !== space.id) {
    return { ok: false, reason: "space_changed" } as const;
  }

  const email = contactEmailSchema.safeParse(participant.email);
  if (!email.success) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "Participant has no usable email address",
    });
  }

  return {
    ok: true,
    spaceId: space.id,
    pollId: participant.pollId,
    email: email.data,
    // Responses older than the limit on names can have a longer one.
    name: participant.name.trim().slice(0, CONTACT_NAME_MAX_LENGTH),
  } as const;
}

// Contact refusals are outcomes the poll page explains, so they stay values.
const refuseContact =
  <const Reason extends string>(reason: Reason) =>
  () =>
    Effect.succeed({ ok: false, reason } as const);

/** Saves someone who responded to a poll. */
export const addParticipantToContactsAction = authActionClient
  .metadata({ actionName: "add_participant_to_contacts" })
  .inputSchema(addParticipantToContactsSchema)
  .action(async ({ ctx, parsedInput }) => {
    const person = await resolveParticipantContact({
      participantId: parsedInput.participantId,
      userId: ctx.user.id,
    });

    if (!person.ok) {
      refresh();
      return person;
    }

    const result = await runEffect(
      createContact({
        spaceId: person.spaceId,
        email: person.email,
        name: person.name,
        source: "response",
        userId: ctx.user.id,
      }).pipe(
        Effect.map((created) => ({ ok: true, ...created }) as const),
        Effect.catchTags({
          NotSpaceMemberError: refuseContact("space_changed"),
          ContactEmailTakenError: refuseContact("email_taken"),
          // Without a group these can't happen; kept as the values they were.
          ContactGroupNotFoundError: refuseContact("group_not_found"),
          ContactGroupFullError: refuseContact("group_full"),
        }),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "contacts:contact_create",
        properties: { source: "response", in_group: false },
        groups: { space: person.spaceId, poll: person.pollId },
      });
    }
    // A refusal means the page is out of date, so it refreshes too.
    refresh();

    return result;
  });

/**
 * Puts someone who responded to a poll in a contact group, saving them as a
 * contact first when they aren't one.
 */
export const addParticipantToContactGroupAction = authActionClient
  .metadata({ actionName: "add_participant_to_contact_group" })
  .inputSchema(participantContactGroupSchema)
  .action(async ({ ctx, parsedInput }) => {
    const person = await resolveParticipantContact({
      participantId: parsedInput.participantId,
      userId: ctx.user.id,
    });

    if (!person.ok) {
      refresh();
      return person;
    }

    const result = await runEffect(
      addPersonToContactGroup({
        spaceId: person.spaceId,
        email: person.email,
        name: person.name,
        source: "response",
        userId: ctx.user.id,
        groupId: parsedInput.groupId,
      }).pipe(
        Effect.map((joined) => ({ ok: true, ...joined }) as const),
        Effect.catchTags({
          NotSpaceMemberError: refuseContact("space_changed"),
          ContactGroupNotFoundError: refuseContact("group_not_found"),
          ContactGroupFullError: refuseContact("group_full"),
        }),
      ),
    );
    refresh();

    if (!result.ok) {
      return result;
    }

    const groups = { space: person.spaceId, poll: person.pollId };
    if (result.created) {
      track(ctx.user, {
        event: "contacts:contact_create",
        properties: { source: "response", in_group: true },
        groups,
      });
    }
    if (result.count > 0) {
      track(ctx.user, {
        event: "contacts:group_contacts_add",
        properties: { count: result.count, mode: "some" },
        groups,
      });
    }

    return { ok: true, created: result.created } as const;
  });

/** Takes someone who responded to a poll out of a group. They stay a contact. */
export const removeParticipantFromContactGroupAction = authActionClient
  .metadata({ actionName: "remove_participant_from_contact_group" })
  .inputSchema(participantContactGroupSchema)
  .action(async ({ ctx, parsedInput }) => {
    const person = await resolveParticipantContact({
      participantId: parsedInput.participantId,
      userId: ctx.user.id,
    });

    if (!person.ok) {
      refresh();
      return person;
    }

    const result = await runEffect(
      removePersonFromContactGroup({
        spaceId: person.spaceId,
        userId: ctx.user.id,
        groupId: parsedInput.groupId,
        email: person.email,
      }).pipe(
        Effect.map(({ count }) => ({ ok: true, count }) as const),
        Effect.catchTag("NotSpaceMemberError", refuseContact("space_changed")),
      ),
    );
    refresh();

    if (!result.ok) {
      return result;
    }

    const { count } = result;
    if (count > 0) {
      track(ctx.user, {
        event: "contacts:group_contacts_remove",
        properties: { count, mode: "some" },
        groups: { space: person.spaceId, poll: person.pollId },
      });
    }

    return { ok: true } as const;
  });

/** Creates a contact group with someone who responded to a poll in it. */
export const createParticipantContactGroupAction = authActionClient
  .metadata({ actionName: "create_participant_contact_group" })
  .inputSchema(createParticipantContactGroupSchema)
  .action(async ({ ctx, parsedInput }) => {
    const person = await resolveParticipantContact({
      participantId: parsedInput.participantId,
      userId: ctx.user.id,
    });

    if (!person.ok) {
      refresh();
      return person;
    }

    const result = await runEffect(
      createContactGroupWithPerson({
        spaceId: person.spaceId,
        groupName: parsedInput.name,
        email: person.email,
        name: person.name,
        source: "response",
        userId: ctx.user.id,
      }).pipe(
        Effect.map((created) => ({ ok: true, ...created }) as const),
        Effect.catchTags({
          NotSpaceMemberError: refuseContact("space_changed"),
          ContactGroupNameTakenError: refuseContact("name_taken"),
          // A new group can't be full with one person in it: a bug, not an
          // outcome, so it reaches the error handler as it always did.
          ContactGroupFullError: (error) => Effect.die(error),
        }),
      ),
    );

    if (result.ok) {
      const groups = { space: person.spaceId, poll: person.pollId };
      if (result.created) {
        track(ctx.user, {
          event: "contacts:contact_create",
          properties: { source: "response", in_group: true },
          groups,
        });
      }
      track(ctx.user, {
        event: "contacts:group_create",
        properties: { contact_count: result.count },
        groups,
      });
    }
    // A refusal means the page is out of date, so it refreshes too.
    refresh();

    return result;
  });
