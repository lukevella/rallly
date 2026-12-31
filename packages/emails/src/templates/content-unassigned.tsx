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
  Link,
  Strong,
  Text,
} from "../components/styled-components";
import { createEmailI18n } from "../i18n";
import type { SendArgs } from "../send";
import { sendRenderedEmail } from "../send";
import type { EmailChrome } from "../types";

export type ContentUnassignedEmailProps = {
  locale?: string;
  chrome: EmailChrome;
  spaceName: string;
  /** The space's unassigned polls, left out when there are none. */
  pollsUrl?: string;
  /** The space's unassigned events, left out when there are none. */
  eventsUrl?: string;
};

async function ContentUnassignedEmail({
  locale = "en",
  chrome,
  spaceName,
  pollsUrl,
  eventsUrl,
}: ContentUnassignedEmailProps) {
  const { t, i18n } = await createEmailI18n(locale);
  const heading = t("contentUnassigned_heading", {
    defaultValue: "Assign polls and events to a member",
  });
  const viewEvents = t("contentUnassigned_viewEvents", {
    defaultValue: "View unassigned events",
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
              i18nKey="contentUnassigned_content"
              defaults="<b>{spaceName}</b> has polls or events that are not assigned to anyone, because the person who created them is no longer a member."
              values={{ spaceName }}
              components={{ b: <Strong /> }}
            />
          </Text>
          <Text>
            {t("contentUnassigned_action", {
              defaultValue:
                "Assign them to another member, or delete the polls and cancel the events you don't need. Until a poll is assigned, you can't book a date for it.",
            })}
          </Text>
          {pollsUrl ? (
            <Button href={pollsUrl} color={chrome.primaryColor}>
              {t("contentUnassigned_viewPolls", {
                defaultValue: "View unassigned polls",
              })}
            </Button>
          ) : null}
          {eventsUrl && pollsUrl ? (
            <Text>
              <Link href={eventsUrl} color={chrome.primaryColor}>
                {viewEvents}
              </Link>
            </Text>
          ) : null}
          {eventsUrl && !pollsUrl ? (
            <Button href={eventsUrl} color={chrome.primaryColor}>
              {viewEvents}
            </Button>
          ) : null}
          <Hr style={{ margin: "16px 0" }} />
          <PoweredBy chrome={chrome} locale={locale} />
        </Container>
      </Body>
    </Html>
  );
}

ContentUnassignedEmail.PreviewProps = {
  locale: "en",
  chrome: previewChrome,
  spaceName: "My Team",
  pollsUrl: "https://app.rallly.co/polls?member=unassigned",
  eventsUrl: "https://app.rallly.co/?member=unassigned",
} as ContentUnassignedEmailProps;

export default ContentUnassignedEmail;

/** Resolves false when the transport failed, so the queue can retry. */
export async function sendContentUnassignedEmail({
  to,
  locale = "en",
  branding,
  props,
  ...rest
}: SendArgs<ContentUnassignedEmailProps>) {
  const { t } = await createEmailI18n(locale);
  return sendRenderedEmail({
    to,
    subject: t("contentUnassigned_subject", {
      defaultValue: "Unassigned polls and events in {spaceName}",
      spaceName: props.spaceName,
    }),
    element: (
      <ContentUnassignedEmail
        {...props}
        locale={locale}
        chrome={resolveChrome(branding)}
      />
    ),
    ...rest,
  });
}
