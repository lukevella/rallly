import { Head, Hr, Html, Img, Preview } from "@react-email/components";
import { Trans } from "react-i18next/TransWithoutContext";

import { resolveChrome } from "../chrome";
import { EventDetails } from "../components/event-details";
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
import type { EmailChrome, EmailConferencing } from "../types";

type FinalizeHostEmailProps = {
  locale?: string;
  chrome: EmailChrome;
  date: string;
  time?: string;
  name: string;
  title: string;
  location?: string;
  conferencing?: EmailConferencing;
  pollUrl: string;
  attendees: string[];
  /** Participants Rallly emailed a calendar invite. Zero when the host chose
   * not to notify, the space sends its own, or the email budget ran out. */
  invitedCount: number;
  /** Whether the event is in the host's Google Calendar, where Google sends
   * the invites. Left out when the host has none connected. */
  googleCalendar?: "created" | "failed";
};

async function FinalizeHostEmail({
  title,
  pollUrl,
  date,
  time,
  location,
  conferencing,
  invitedCount,
  googleCalendar,
  locale = "en",
  chrome,
}: FinalizeHostEmailProps) {
  const { t, i18n } = await createEmailI18n(locale);
  const heading = t("finalizeHost_heading", {
    defaultValue: "Final date booked!",
  });
  const invitesSummary =
    googleCalendar === "created"
      ? t("finalizeHost_googleCalendarCreated", {
          defaultValue:
            "{count, plural, =0 {The event is in your Google Calendar. No invites were sent to participants.} one {The event is in your Google Calendar. Google has sent an invite to 1 participant.} other {The event is in your Google Calendar. Google has sent invites to # participants.}}",
          count: invitedCount,
        })
      : t("finalizeHost_invitesSent", {
          defaultValue:
            "{count, plural, =0 {We haven't sent calendar invites to participants.} one {We've sent a calendar invite to 1 participant.} other {We've sent calendar invites to # participants.}}",
          count: invitedCount,
        });
  return (
    <Html>
      <Head />
      <Preview>{`${heading} ${invitesSummary}`}</Preview>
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
              i18nKey="finalizeHost_content"
              values={{ title }}
              components={{
                b: <Strong />,
              }}
              defaults="<b>{title}</b> has been booked for:"
            />
          </Text>
          <EventDetails
            date={date}
            time={time}
            location={location}
            conferencing={conferencing}
            baseUrl={chrome.baseUrl}
            locale={locale}
          />
          {googleCalendar === "failed" ? (
            <Text>
              {t("finalizeHost_googleCalendarFailed", {
                defaultValue:
                  "We couldn't add this event to your Google Calendar. Use the attached file to add it yourself.",
              })}
            </Text>
          ) : null}
          <Text>{invitesSummary}</Text>
          <Button href={pollUrl} color={chrome.primaryColor}>
            {t("finalizeHost_button", { defaultValue: "View Event" })}
          </Button>
          <Hr style={{ margin: "16px 0" }} />
          <PoweredBy chrome={chrome} locale={locale} />
        </Container>
      </Body>
    </Html>
  );
}

FinalizeHostEmail.PreviewProps = {
  name: "John Doe",
  location: "Codfather, 100 Fish Street, London",
  conferencing: {
    provider: "meet",
    url: "https://meet.google.com/oce-zdyd-aoq",
  },
  attendees: ["johndoe@example.com", "janedoe@example.com"],
  invitedCount: 2,
  title: "Untitled Poll",
  pollUrl: "https://rallly.co",
  date: "Friday, 12th June 2020",
  time: "6:00 PM to 11:00 PM BST",
  locale: "en",
  chrome: previewChrome,
} as FinalizeHostEmailProps;

export default FinalizeHostEmail;

export async function sendFinalizeHostEmail({
  to,
  locale = "en",
  branding,
  props,
  ...rest
}: SendArgs<FinalizeHostEmailProps>) {
  const { t } = await createEmailI18n(locale);
  await sendRenderedEmail({
    to,
    subject: t("finalizeHost_subject", {
      defaultValue: "Date booked for {title}",
      title: props.title,
    }),
    element: (
      <FinalizeHostEmail
        {...props}
        locale={locale}
        chrome={resolveChrome(branding)}
      />
    ),
    ...rest,
  });
}
