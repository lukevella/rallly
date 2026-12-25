import { Trans } from "react-i18next/TransWithoutContext";
import { getTranslation } from "@/i18n/server";

// Takes the title as a prop: interpolated into the translation, a title with
// markup in it would be parsed as part of the message.
function PollTitle({ title }: { title: string }) {
  return <strong className="wrap-anywhere text-foreground">{title}</strong>;
}

/** Why a guest is asked to log in: to manage the poll they just created. */
export async function GuestPollDescription({
  title,
  isRegistrationEnabled,
}: {
  title: string;
  isRegistrationEnabled: boolean;
}) {
  const { t, i18n } = await getTranslation();

  return isRegistrationEnabled ? (
    <Trans
      t={t}
      i18n={i18n}
      ns="app"
      i18nKey="loginToManagePollDescription"
      defaults="Log in or create an account to manage <poll/>. All polls you created as a guest in this browser will be added to your current space."
      components={{ poll: <PollTitle title={title} /> }}
    />
  ) : (
    <Trans
      t={t}
      i18n={i18n}
      ns="app"
      i18nKey="loginToManagePollDescriptionNoSignUp"
      defaults="Log in to manage <poll/>. All polls you created as a guest in this browser will be added to your current space."
      components={{ poll: <PollTitle title={title} /> }}
    />
  );
}
