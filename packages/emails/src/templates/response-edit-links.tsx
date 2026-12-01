import { Head, Hr, Html, Img, Preview, Section } from "@react-email/components";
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

type ResponseEditLinksEmailProps = {
  locale?: string;
  chrome: EmailChrome;
  title: string;
  /** Every response on the poll under this address. */
  responses: Array<{ name: string; editUrl: string }>;
};

async function ResponseEditLinksEmail({
  title,
  responses,
  locale = "en",
  chrome,
}: ResponseEditLinksEmailProps) {
  const { t, i18n } = await createEmailI18n(locale);
  return (
    <Html>
      <Head />
      <Preview>
        {t("responseEditLinks_preview", {
          defaultValue: "Use the link below to change your response",
        })}
      </Preview>
      <Body>
        <Container>
          <Img
            src={chrome.logoUrl}
            height="42"
            style={{ marginBottom: 32, borderRadius: 6 }}
            alt={chrome.appName}
          />
          <Heading>
            {t("responseEditLinks_heading", {
              defaultValue: "Change your response",
            })}
          </Heading>
          <Text>
            <Trans
              t={t}
              i18n={i18n}
              ns="emails"
              i18nKey="responseEditLinks_content"
              defaults="You asked for a link to change your response to <b>{title}</b>. While the poll is still open you can change it using the {count, plural, one {link} other {links}} below."
              components={{ b: <Strong /> }}
              values={{ title, count: responses.length }}
            />
          </Text>
          {responses.length === 1 ? (
            <Button
              id="editSubmissionUrl"
              href={responses[0]?.editUrl}
              color={chrome.primaryColor}
            >
              <Trans
                t={t}
                i18n={i18n}
                ns="emails"
                i18nKey="responseEditLinks_button"
                defaults="Review response on {domain}"
                values={{ domain: chrome.domain }}
              />
            </Button>
          ) : (
            responses.map((response) => (
              <Section key={response.editUrl} style={{ marginBottom: 12 }}>
                <Button href={response.editUrl} color={chrome.primaryColor}>
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="emails"
                    i18nKey="responseEditLinks_namedButton"
                    defaults="Review {name}'s response"
                    values={{ name: response.name }}
                  />
                </Button>
              </Section>
            ))
          )}
          <Hr style={{ margin: "16px 0" }} />
          <Text small light={true}>
            <Trans
              t={t}
              i18n={i18n}
              ns="emails"
              i18nKey="responseEditLinks_footnote"
              defaults="You are receiving this email because someone asked for the edit link to a response on <domain />. If this wasn't you, please ignore this email."
              components={{
                domain: (
                  <Link color={chrome.primaryColor} href={chrome.baseUrl}>
                    {chrome.domain}
                  </Link>
                ),
              }}
            />
          </Text>
          <PoweredBy chrome={chrome} locale={locale} />
        </Container>
      </Body>
    </Html>
  );
}

ResponseEditLinksEmail.PreviewProps = {
  title: "Untitled Poll",
  responses: [
    { name: "Jessie Smith", editUrl: "https://rallly.co" },
    { name: "Sam Smith", editUrl: "https://rallly.co/2" },
  ],
  locale: "en",
  chrome: previewChrome,
} as ResponseEditLinksEmailProps;

export default ResponseEditLinksEmail;

export async function sendResponseEditLinksEmail({
  to,
  locale = "en",
  branding,
  props,
  ...rest
}: SendArgs<ResponseEditLinksEmailProps>) {
  const { t } = await createEmailI18n(locale);
  await sendRenderedEmail({
    to,
    subject: t("responseEditLinks_subject", {
      defaultValue: "Change your response to {title}",
      title: props.title,
    }),
    element: (
      <ResponseEditLinksEmail
        {...props}
        locale={locale}
        chrome={resolveChrome(branding)}
      />
    ),
    ...rest,
  });
}
