import { redirect } from "next/navigation";
import { getSetupDoneHref, getSetupStepHref } from "@/app/setup/steps";
import { loadOptionalOwnedSpace } from "@/features/space/loaders";
import { loadUser } from "@/features/user/loaders";

/**
 * Entry point the onboarding gates send to: resumes at the first step that
 * isn't done. Name and a space are required, mirroring resolveOnboarding in
 * features/space/loaders.ts.
 * Renders nothing, so it awaits at the top for a server redirect rather than
 * streaming a client one.
 */
export default async function SetupPage(props: {
  searchParams: Promise<{ redirectTo?: string }>;
}) {
  const [user, space, { redirectTo }] = await Promise.all([
    loadUser(),
    loadOptionalOwnedSpace(),
    props.searchParams,
  ]);

  if (!user.name) {
    redirect(getSetupStepHref("profile", redirectTo));
  }

  if (!space) {
    redirect(getSetupStepHref("space", redirectTo));
  }

  redirect(getSetupDoneHref(redirectTo));
}
