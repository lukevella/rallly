import "server-only";

import { sendRawEmail } from "@rallly/emails";
import { Effect } from "effect";
import { track } from "@/lib/posthog";

export const submitFeedback = Effect.fn("feedback.submitFeedback")(function* ({
  userId,
  userName,
  userEmail,
  content,
}: {
  userId: string;
  userName: string;
  userEmail: string;
  content: string;
}) {
  // The mailer logs and swallows transport failures, so this never rejects;
  // the user sees success either way, as before.
  yield* Effect.promise(() =>
    sendRawEmail({
      to: "feedback@rallly.co",
      replyTo: userEmail,
      subject: "Feedback",
      text: `User: ${userName} (${userEmail})\n\n${content}`,
    }),
  );

  // Feedback is only reachable through authActionClient, which rejects guests.
  track({ id: userId, isGuest: false }, { event: "feedback_send" });
});
