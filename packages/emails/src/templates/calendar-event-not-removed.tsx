import { Head, Hr, Html, Img, Preview } from "@react-email/components";
import { Trans } from "react-i18next/TransWithoutContext";

import { resolveChrome } from "../chrome";
import { PoweredBy } from "../components/powered-by";
import { previewChrome } from "../components/preview-chrome";
import {
  Body,
  Button,
  Container,
  Heading,
  Strong,
  Text,
} from "../components/styled-components";
import { createEmailI18n } from "../i18n";
import type { SendArgs } from "../send";
import { sendRenderedEmail } from "../send";
import type { EmailChrome } from "../types";

export type CalendarEventNotRemovedEmailProps = {
  locale?: string;
  chrome: EmailChrome;
  title: string;
  /** The event in Google Calendar. */
  eventUrl: string;
  /** Whether the host chose to tell the guests about the cancellation. */
  notifyGuests: boolean;
};

async function CalendarEventNotRemovedEmail({
  locale = "en",
  chrome,
  title,
  eventUrl,
  notifyGuests,
}: CalendarEventNotRemovedEmailProps) {
  const { t, i18n } = await createEmailI18n(locale);
  const heading = t("calendarEventNotRemoved_heading", {
    defaultValue: "Delete this event from Google Calendar",
  });
  return (
    <Html>
      <Head />
      <Preview>{heading}</Preview>
      <Body>
        <Container>
          <Img
            src={chrome.logoUrl}
            height="42"
            style={{ marginBottom: 32, borderRadius: 6 }}
            alt={chrome.appName}
          />
          <Heading>{heading}</Heading>
          <Text>
            <Trans
              t={t}
              i18n={i18n}
              ns="emails"
              i18nKey="calendarEventNotRemoved_content"
              defaults="<b>{title}</b> was canceled, but {appName} couldn't remove it from your Google Calendar. It is still in your calendar and in the calendars of any guests Google invited."
              values={{ title, appName: chrome.appName }}
              components={{ b: <Strong /> }}
            />
          </Text>
          <Text>
            {notifyGuests
              ? t("calendarEventNotRemoved_deleteAndNotify", {
                  defaultValue:
                    "Open the event and delete it. Google asks if you want to tell the guests that it is canceled.",
                })
              : t("calendarEventNotRemoved_delete", {
                  defaultValue: "Open the event and delete it.",
                })}
          </Text>
          <Button href={eventUrl} color={chrome.primaryColor}>
            {t("calendarEventNotRemoved_button", {
              defaultValue: "Open in Google Calendar",
            })}
          </Button>
          <Hr style={{ margin: "16px 0" }} />
          <PoweredBy chrome={chrome} locale={locale} />
        </Container>
      </Body>
    </Html>
  );
}

CalendarEventNotRemovedEmail.PreviewProps = {
  locale: "en",
  chrome: previewChrome,
  title: "Team offsite",
  eventUrl: "https://calendar.google.com",
  notifyGuests: true,
} as CalendarEventNotRemovedEmailProps;

export default CalendarEventNotRemovedEmail;

/** Resolves false when the transport failed, so the queue can retry. */
export async function sendCalendarEventNotRemovedEmail({
  to,
  locale = "en",
  branding,
  props,
  ...rest
}: SendArgs<CalendarEventNotRemovedEmailProps>) {
  const { t } = await createEmailI18n(locale);
  return sendRenderedEmail({
    to,
    subject: t("calendarEventNotRemoved_subject", {
      defaultValue: "Delete {title} from Google Calendar",
      title: props.title,
    }),
    element: (
      <CalendarEventNotRemovedEmail
        {...props}
        locale={locale}
        chrome={resolveChrome(branding)}
      />
    ),
    ...rest,
  });
}
