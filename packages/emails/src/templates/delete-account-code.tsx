import { Head, Hr, Html, Img, Preview } from "@react-email/components";
import { Trans } from "react-i18next/TransWithoutContext";

import { resolveChrome } from "../chrome";
import { PoweredBy } from "../components/powered-by";
import { previewChrome } from "../components/preview-chrome";
import {
  Body,
  Container,
  Heading,
  Link,
  Text,
  trackingWide,
} from "../components/styled-components";
import { createEmailI18n } from "../i18n";
import type { SendArgs } from "../send";
import { sendRenderedEmail } from "../send";
import type { EmailChrome } from "../types";

type DeleteAccountCodeEmailProps = {
  locale?: string;
  chrome: EmailChrome;
  code: string;
};

async function DeleteAccountCodeEmail({
  code,
  locale = "en",
  chrome,
}: DeleteAccountCodeEmailProps) {
  const { t, i18n } = await createEmailI18n(locale);
  return (
    <Html>
      <Head />
      <Preview>
        {t("deleteAccountCode_preview", {
          defaultValue: "Your 6-digit code is: {code}",
          code,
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
            {t("deleteAccountCode_heading", {
              defaultValue: "Confirm account deletion",
            })}
          </Heading>
          <Text>
            {t("deleteAccountCode_text", {
              defaultValue:
                "Use the following 6-digit verification code to permanently delete your account",
            })}
          </Text>
          <Text
            style={{
              ...trackingWide,
              fontSize: "32px",
              fontWeight: 600,
            }}
            id="code"
          >
            {code}
          </Text>
          <Text light={true}>
            {t("deleteAccountCode_codeValid", {
              defaultValue: "This code is valid for 15 minutes",
            })}
          </Text>
          <Hr />
          <Text small light={true}>
            <Trans
              t={t}
              i18n={i18n}
              ns="emails"
              i18nKey="deleteAccountCode_content2"
              defaults="You're receiving this email because a request was made to delete your account on <domain />. If this wasn't you, don't share this code and contact <a>{supportEmail}</a>."
              values={{ supportEmail: chrome.supportEmail }}
              components={{
                domain: (
                  <Link color={chrome.primaryColor} href={chrome.baseUrl}>
                    {chrome.domain}
                  </Link>
                ),
                a: (
                  <Link
                    color={chrome.primaryColor}
                    href={`mailto:${chrome.supportEmail}`}
                  />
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

DeleteAccountCodeEmail.PreviewProps = {
  code: "123456",
  locale: "en",
  chrome: previewChrome,
} as DeleteAccountCodeEmailProps;

export default DeleteAccountCodeEmail;

export async function sendDeleteAccountCodeEmail({
  to,
  locale = "en",
  branding,
  props,
  ...rest
}: SendArgs<DeleteAccountCodeEmailProps>) {
  const { t } = await createEmailI18n(locale);
  return sendRenderedEmail({
    to,
    subject: t("deleteAccountCode_subject", {
      defaultValue: "Confirm account deletion",
    }),
    element: (
      <DeleteAccountCodeEmail
        {...props}
        locale={locale}
        chrome={resolveChrome(branding)}
      />
    ),
    ...rest,
  });
}
