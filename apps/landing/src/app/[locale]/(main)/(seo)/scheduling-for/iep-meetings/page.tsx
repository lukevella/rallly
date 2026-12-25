"use cache";

import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { Trans } from "react-i18next/TransWithoutContext";
import { PeopleBadge, PollsBadge } from "@/components/home/animated-number";
import { Cta } from "@/components/home/cta";
import { FaqItem, FaqSection } from "@/components/home/faq";
import { Hero } from "@/components/home/hero";
import { HeroDemo } from "@/components/home/hero-demo/hero-demo";
import { HowItWorks } from "@/components/home/how-it-works/how-it-works";
import { SocialProof } from "@/components/home/social-proof";
import { Stats } from "@/components/home/stats";
import { Section } from "@/components/section";
import { LinkBase } from "@/i18n/client/link";
import { getTranslation } from "@/i18n/server";
import { getAlternates } from "@/lib/alternates";
import { getMonthlyPollCount, getMonthlyVoterCount } from "@/lib/data";

const linkClassName =
  "text-gray-800 underline underline-offset-2 hover:text-gray-600";

export default async function Page(props: {
  params: Promise<{ locale: string }>;
}) {
  cacheLife("hours");
  const { locale } = await props.params;
  const { t } = await getTranslation(locale, ["home"]);
  const [pollCount, voterCount] = await Promise.all([
    getMonthlyPollCount(),
    getMonthlyVoterCount(),
  ]);
  return (
    <div className="divide-y">
      <Section>
        <Hero
          wideDescription
          title={t("iepMeetingsTitle", {
            ns: "home",
            defaultValue: "Scheduling for IEP meetings",
          })}
          description={t("iepMeetingsDescription", {
            ns: "home",
            defaultValue:
              "Find a time the family, teachers and service providers can all make without a week of phone tag. Offer a few times, send one link, and confirm the meeting once everyone has responded. Free, and parents do not need an account.",
          })}
        >
          <HeroDemo locale={locale} preset="iepMeeting" />
        </Hero>
        <Stats className="mt-8 sm:mt-24">
          <Trans
            t={t}
            ns="home"
            i18nKey="statsLast30Days"
            defaults="<0>{voterCount, plural, one {# person} other {# people}}</0> voted on <1>{pollCount, plural, one {# poll} other {# polls}}</1> in the last 30 days"
            values={{ voterCount, pollCount }}
            components={[
              <PeopleBadge key="people" locale={locale} />,
              <PollsBadge key="polls" locale={locale} />,
            ]}
          />
        </Stats>
      </Section>
      <HowItWorks locale={locale} />
      <SocialProof locale={locale} />
      <div className="divide-y">
        <FaqSection
          locale={locale}
          title={
            <Trans
              t={t}
              ns="home"
              i18nKey="faqTitle"
              defaults="Frequently asked questions"
            />
          }
        >
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="iepMeetingsFaqHow"
                defaults="How do I find a time that works for the whole IEP team?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="iepMeetingsFaqHowAnswer"
              defaults="Create a <0>scheduling poll</0> with the times you can offer and send the link to the parents, teachers, related service providers and the district representative. Each person marks the times they can make, and you can see at a glance which time works for everyone instead of collecting answers by phone and email."
              components={[
                <LinkBase
                  key="scheduling-poll"
                  className={linkClassName}
                  href="/free-scheduling-poll"
                />,
              ]}
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="iepMeetingsFaqParents"
                defaults="Do parents need an account to respond?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="iepMeetingsFaqParentsAnswer"
              defaults="No. Parents open the link on their phone or computer, enter their name and pick the times they can make. Rallly shows its buttons and labels in the language their browser uses, including Spanish and Chinese, so families who prefer another language can still respond on their own."
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="iepMeetingsFaqPrivacy"
                defaults="How should I protect student privacy?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="iepMeetingsFaqPrivacyAnswer"
              defaults="Anyone with the link can open the poll, so keep student details out of it. Use initials rather than a full name, and never put a diagnosis or anything from the plan in the title or description. We do not show ads or sell data, polls on the free plan are deleted automatically once they become inactive, and schools that need one can sign our <0>data processing agreement</0>."
              components={[
                <LinkBase key="dpa" className={linkClassName} href="/dpa" />,
              ]}
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="iepMeetingsFaqRecord"
                defaults="Can I keep a record of the times I offered?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="iepMeetingsFaqRecordAnswer"
              defaults="Yes. The poll keeps the times you offered and how each person responded, which helps when you need to show the attempts you made to find a mutually agreeable time. If a parent gives you their availability over the phone, you can add them and fill in their answers yourself."
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="iepMeetingsFaqOtherMeetings"
                defaults="Does it work for 504 meetings and annual reviews too?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="iepMeetingsFaqOtherMeetingsAnswer"
              defaults="Yes. Any meeting that needs a family and several staff members in the same room works the same way: 504 plan meetings, annual reviews, eligibility and reevaluation meetings, and parent conferences. Each one is its own poll, so your caseload stays easy to follow."
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="iepMeetingsFaqHideNames"
                defaults="Can I stop respondents from seeing each other's names?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="iepMeetingsFaqHideNamesAnswer"
              defaults="Yes. With <0>Rallly Pro</0> you can hide the participant list, so each person sees the times that work without seeing who else responded. Pro also lets you add your school's logo and colours."
              components={[
                <LinkBase
                  key="pricing"
                  className={linkClassName}
                  href="/pricing"
                />,
              ]}
            />
          </FaqItem>
        </FaqSection>
        <Section className="sm:py-24">
          <Cta
            locale={locale}
            title={
              <Trans
                t={t}
                ns="home"
                i18nKey="iepMeetingsFinalCtaTitle"
                defaults="Ready to schedule your next IEP meeting?"
              />
            }
            description={
              <Trans
                t={t}
                ns="home"
                i18nKey="iepMeetingsFinalCtaDescription"
                defaults="Offer a few times, send one link to the family and the team, and stop trading phone calls to find a date."
              />
            }
            buttonLabel={
              <Trans
                t={t}
                ns="home"
                i18nKey="createAPoll"
                defaults="Create a poll"
              />
            }
            hint={
              <Trans
                t={t}
                ns="home"
                i18nKey="hint"
                defaults="It's free! No login required."
              />
            }
          />
        </Section>
      </div>
    </div>
  );
}

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  cacheLife("max");
  const { locale } = await props.params;
  const { t } = await getTranslation(locale, "home");
  return {
    alternates: getAlternates({ locale, path: "/scheduling-for/iep-meetings" }),
    title: t("iepMeetingsMetaTitle", {
      ns: "home",
      defaultValue: "IEP Meeting Scheduling Poll for Schools",
    }),
    description: t("iepMeetingsMetaDescription", {
      ns: "home",
      defaultValue:
        "Rallly is a free scheduling poll for IEP and 504 meetings. Offer times, send parents and staff one link, and find a time that works. No account needed.",
    }),
  };
}
