import { PostHogInit } from "@rallly/posthog/client";
import { getSession } from "@/lib/auth";

// Lives in the root layout so every route captures, including the login,
// setup and quick-create pages that mount no UserProvider. Wraps the page
// content rather than sitting beside it: the session read streams under a
// Suspense boundary, and a sibling boundary can resolve after the page's
// own gates have hydrated and run their effects. As an ancestor it always
// renders first, so the visitor's identity is known before any queued event
// is sent. getSession is request-cached, so the inner gates share this read.
// Deferred so the SDK loads after the page, not during its startup.
export async function PostHogSessionInit({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  const user = session?.user;

  return (
    <PostHogInit distinctId={user && !user.isGuest ? user.id : null} defer>
      {children}
    </PostHogInit>
  );
}
