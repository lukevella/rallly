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

export type ContentUnassignedEmailProps = {
  locale?: string;
  chrome: EmailChrome;
  spaceName: string;
  pollsUrl: string;
};

async function ContentUnassignedEmail({
  locale = "en",
  chrome,
  spaceName,
  pollsUrl,
}: ContentUnassignedEmailProps) {
  const { t, i18n } = await createEmailI18n(locale);
  const heading = t("contentUnassigned_heading", {
    defaultValue: "Assign polls to a member",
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
              defaults="<b>{spaceName}</b> has polls that are not assigned to anyone, because the person who created them is no longer a member."
              values={{ spaceName }}
              components={{ b: <Strong /> }}
            />
          </Text>
          <Text>
            {t("contentUnassigned_action", {
              defaultValue:
                "Assign them to another member, or delete the ones you don't need. Until a poll is assigned, you can't book a date for it.",
            })}
          </Text>
          <Button href={pollsUrl} color={chrome.primaryColor}>
            {t("contentUnassigned_viewPolls", {
              defaultValue: "View unassigned polls",
            })}
          </Button>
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
      defaultValue: "Unassigned polls in {spaceName}",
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
