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
          title={t("thesisDefenseTitle", {
            ns: "home",
            defaultValue: "Scheduling a thesis defense",
          })}
          description={t("thesisDefenseDescription", {
            ns: "home",
            defaultValue:
              "Line up the supervisor, the internal examiner and an external in another country without a month of email. Share one link, let each examiner mark what works in their own time zone, and confirm the slot. Free, and examiners do not need an account.",
          })}
        >
          <HeroDemo locale={locale} preset="thesisDefense" />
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
                i18nKey="thesisDefenseFaqTimeZones"
                defaults="How does it handle examiners in other countries?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="thesisDefenseFaqTimeZonesAnswer"
              defaults="Each examiner sees the proposed slots in their own time zone automatically, so an external in Melbourne and a supervisor in Berlin are looking at the same slot without either of them converting anything. Nobody has to work out what a time means locally."
            />{" "}
            <Trans
              t={t}
              ns="home"
              i18nKey="faqTimeZonesPlanner"
              defaults="To choose which times to offer, line up everyone's working hours in the <0>time zone meeting planner</0>."
              components={[
                <LinkBase
                  key="planner"
                  className="text-gray-800 underline underline-offset-2 hover:text-gray-600"
                  href="/tools/time-zone-meeting-planner"
                />,
              ]}
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="thesisDefenseFaqExternal"
                defaults="Can an external examiner respond without an account?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="thesisDefenseFaqExternalAnswer"
              defaults="Yes. Anyone with the link can reply whether or not they use Rallly, and whichever system their own institution runs. That matters for externals, who are usually the hardest person to reach and the least likely to sign up for another tool."
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="thesisDefenseFaqEveryone"
                defaults="Everyone has to attend, not just most people. Does that work?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="thesisDefenseFaqEveryoneAnswer"
              defaults="Yes. Every slot shows exactly who can make it and who cannot, rather than only a total, so you can find the slots where the whole panel is free and rule out the ones where a required examiner said no. If none work, you offer another round of dates."
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="thesisDefenseFaqHowManyDates"
                defaults="How many dates should we offer?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="thesisDefenseFaqHowManyDatesAnswer"
              defaults="Between 5 and 10, spread across different days. A short list is quicker for busy examiners to answer, and you can add more dates later if none of them work. Our guide on <0>how to schedule a thesis defense</0> walks through the whole process."
              components={[
                <LinkBase
                  key="guide"
                  className="text-gray-800 underline underline-offset-2 hover:text-gray-600"
                  href="/blog/how-to-schedule-a-thesis-defense"
                />,
              ]}
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="thesisDefenseFaqOnBehalf"
                defaults="Can a coordinator run this on behalf of the candidate?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="thesisDefenseFaqOnBehalfAnswer"
              defaults="Yes. Graduate school administrators often create and manage the poll themselves, so the responses come back to them and they set the final time. You can also add an examiner and fill in their availability yourself when they email their times instead of using the link."
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="thesisDefenseFaqBranding"
                defaults="Can polls carry our university branding?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="thesisDefenseFaqBrandingAnswer"
              defaults="With <0>Rallly Pro</0> you can add your own logo and colours and remove Rallly attribution, so a poll you send to an external examiner looks like it came from your department."
              components={[
                <LinkBase
                  key="pricing"
                  className="text-gray-800 underline underline-offset-2 hover:text-gray-600"
                  href="/pricing"
                />,
              ]}
            />
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                ns="home"
                i18nKey="faqPrivacy"
                defaults="Is my data private?"
              />
            }
          >
            <Trans
              t={t}
              ns="home"
              i18nKey="faqPrivacyAnswer"
              defaults="Yes. Privacy is central to how we build Rallly. We do not show ads or sell your data, we collect only what we need to run the service, and polls on the free plan are deleted automatically once they become inactive. Rallly is also open source, so anyone can inspect how their data is handled. You can read the details in our <0>privacy policy</0>."
              components={[
                <LinkBase
                  key="privacy"
                  className="text-gray-800 underline underline-offset-2 hover:text-gray-600"
                  href="/privacy-policy"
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
                i18nKey="thesisDefenseFinalCtaTitle"
                defaults="Ready to get the defense in the diary?"
              />
            }
            description={
              <Trans
                t={t}
                ns="home"
                i18nKey="thesisDefenseFinalCtaDescription"
                defaults="Set up your poll in under a minute, send one link to the panel, and stop converting time zones by hand."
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
    alternates: getAlternates({
      locale,
      path: "/scheduling-for/thesis-defense",
    }),
    title: t("thesisDefenseMetaTitle", {
      ns: "home",
      defaultValue: "Schedule a Thesis Defense or Viva",
    }),
    description: t("thesisDefenseMetaDescription", {
      ns: "home",
      defaultValue:
        "Rallly is a free scheduling tool for thesis defenses and vivas. Find a slot that suits every examiner across time zones with one link. No account needed.",
    }),
  };
}
