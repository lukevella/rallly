"use server";

import { Effect } from "effect";
import { refresh } from "next/cache";

import { getActiveSpaceForUser } from "@/features/space/data";
import { updateSpaceSelfManagedParticipantEmails } from "@/features/space/mutations";
import { loadOptionalUser } from "@/features/user/loaders";
import { runEffect } from "@/lib/effect/run";
import { AppError } from "@/lib/errors/app-error";
import { identifyGroup, track } from "@/lib/posthog";
import {
  authActionClient,
  createRateLimitMiddleware,
} from "@/lib/safe-action/server";
import { getWebhookAccess } from "./data";
import {
  createWebhook,
  deleteWebhook,
  sendWebhookTestEvent,
  setWebhookEnabled,
} from "./mutations";
import {
  createWebhookInputSchema,
  deleteWebhookSchema,
  sendWebhookTestEventSchema,
  setSelfManagedParticipantEmailsSchema,
  setWebhookEnabledSchema,
} from "./schema";
import { WebhookSender } from "./service";

// The UI never offers these actions to users without webhook access, so a
// failed gate is unexpected here — throw for the global error handler.
async function requireWebhookAccess({
  allowWithoutPro = false,
}: {
  allowWithoutPro?: boolean;
} = {}) {
  const user = await loadOptionalUser();

  if (!user) {
    throw new AppError({
      code: "UNAUTHORIZED",
      message: "You are not authenticated.",
    });
  }

  const space = await getActiveSpaceForUser(user.id);

  if (!space) {
    throw new AppError({
      code: "NOT_FOUND",
      message: "Space not found",
    });
  }

  const access = getWebhookAccess(user, space);

  if (
    access !== "allowed" &&
    !(allowWithoutPro && access === "needs_upgrade")
  ) {
    throw new AppError({
      code: "FORBIDDEN",
      message: "Webhooks are not enabled for this user or space",
    });
  }

  return { user, space };
}

/**
 * The settings page only lists the space's own endpoints, so a target that
 * is gone or belongs elsewhere is a stale page or a forged id, not a state
 * the client renders: both go to the safe-action error handler.
 */
const targetErrorHandlers = {
  WebhookNotFoundError: () =>
    Effect.fail(
      new AppError({ code: "NOT_FOUND", message: "Webhook not found" }),
    ),
  WebhookForbiddenError: () =>
    Effect.fail(
      new AppError({
        code: "FORBIDDEN",
        message: "You do not have permission to manage this webhook",
      }),
    ),
};

export const createWebhookAction = authActionClient
  .metadata({ actionName: "create_webhook" })
  .inputSchema(createWebhookInputSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = await requireWebhookAccess();

    // The limit is an outcome the dialog explains, so it stays a value.
    const result = await runEffect(
      createWebhook({
        spaceId: space.id,
        url: parsedInput.url,
        events: parsedInput.events,
      }).pipe(
        Effect.map((created) => ({ ok: true, ...created }) as const),
        Effect.catchTag("WebhookLimitReachedError", () =>
          Effect.succeed({
            ok: false,
            reason: "max_webhooks_exceeded",
          } as const),
        ),
      ),
    );

    if (result.ok) {
      track(ctx.user, {
        event: "developer:webhook_create",
        groups: {
          space: space.id,
        },
      });
    }

    refresh();

    return result;
  });

export const setWebhookEnabledAction = authActionClient
  .metadata({ actionName: "set_webhook_enabled" })
  .inputSchema(setWebhookEnabledSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = await requireWebhookAccess();

    await runEffect(
      setWebhookEnabled({
        spaceId: space.id,
        webhookId: parsedInput.webhookId,
        enabled: parsedInput.enabled,
      }).pipe(Effect.catchTags(targetErrorHandlers)),
    );

    track(ctx.user, {
      event: parsedInput.enabled
        ? "developer:webhook_enable"
        : "developer:webhook_disable",
      groups: {
        space: space.id,
      },
    });

    refresh();
  });

/**
 * Lives here rather than with the other space settings because it depends on
 * webhooks: they are how the space learns which emails to send.
 */
export const setSelfManagedParticipantEmailsAction = authActionClient
  .metadata({ actionName: "set_self_managed_participant_emails" })
  .inputSchema(setSelfManagedParticipantEmailsSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { enabled } = parsedInput;
    // Turning a Pro setting off is always allowed.
    const { space } = await requireWebhookAccess({ allowWithoutPro: !enabled });

    await runEffect(
      updateSpaceSelfManagedParticipantEmails({ spaceId: space.id, enabled }),
    );

    identifyGroup({
      groupType: "space",
      groupKey: space.id,
      properties: {
        self_managed_emails: enabled,
      },
    });

    track(ctx.user, {
      event: enabled
        ? "developer:self_managed_emails_enable"
        : "developer:self_managed_emails_disable",
      groups: {
        space: space.id,
      },
    });

    refresh();
  });

export const deleteWebhookAction = authActionClient
  .metadata({ actionName: "delete_webhook" })
  .inputSchema(deleteWebhookSchema)
  .action(async ({ ctx, parsedInput }) => {
    const { space } = await requireWebhookAccess();

    await runEffect(
      deleteWebhook({
        spaceId: space.id,
        webhookId: parsedInput.webhookId,
      }).pipe(Effect.catchTags(targetErrorHandlers)),
    );

    track(ctx.user, {
      event: "developer:webhook_delete",
      groups: {
        space: space.id,
      },
    });

    refresh();
  });

// Each call is an outbound request to a URL the owner chose, so it is
// limited: enough to fix a receiver and try again, not enough to use Rallly
// to hammer someone else's server.
export const sendWebhookTestEventAction = authActionClient
  .metadata({ actionName: "send_webhook_test_event" })
  .inputSchema(sendWebhookTestEventSchema)
  .use(createRateLimitMiddleware({ requests: 10, duration: "1 m", by: "user" }))
  .action(async ({ ctx, parsedInput }) => {
    const { space } = await requireWebhookAccess();

    const result = await runEffect(
      sendWebhookTestEvent({
        spaceId: space.id,
        webhookId: parsedInput.webhookId,
      }).pipe(
        Effect.catchTags(targetErrorHandlers),
        Effect.provide(WebhookSender.layer),
      ),
    );

    track(ctx.user, {
      event: "developer:webhook_test_send",
      properties: { ok: result.ok, status: result.status },
      groups: {
        space: space.id,
      },
    });

    refresh();

    return result;
  });
