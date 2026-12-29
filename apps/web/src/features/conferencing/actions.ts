"use server";

import { Effect } from "effect";
import { refresh } from "next/cache";

import { runEffect } from "@/lib/effect/run";
import { authActionClient } from "@/lib/safe-action/server";
import { disconnectConferencingConnection } from "./mutations";
import { disconnectConferencingConnectionSchema } from "./schema";
import { ConferencingMeetings } from "./service";

export const disconnectConferencingConnectionAction = authActionClient
  .metadata({ actionName: "disconnect_conferencing_connection" })
  .inputSchema(disconnectConferencingConnectionSchema)
  .action(async ({ ctx, parsedInput }) => {
    await runEffect(
      disconnectConferencingConnection({
        userId: ctx.user.id,
        id: parsedInput.id,
      }).pipe(Effect.provide(ConferencingMeetings.layer)),
    );

    refresh();
  });
