"use cache";

import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import type * as React from "react";
import { Trans } from "react-i18next/TransWithoutContext";
import { Cta } from "@/components/home/cta";
import { FaqItem, FaqSection } from "@/components/home/faq";
import {
  Section,
  SectionContent,
  SectionDescription,
  SectionHeading,
  SectionSplit,
  SectionTitle,
} from "@/components/section";
import { GlobeGraphic } from "@/components/tools/time-zone-planner/globe-graphic";
import type { TimeZonePlannerLabels } from "@/components/tools/time-zone-planner/planner";
import { TimeZonePlanner } from "@/components/tools/time-zone-planner/planner";
import { getTranslation } from "@/i18n/server";
import { getAlternates } from "@/lib/alternates";

const path = "/tools/time-zone-meeting-planner";

function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="grid gap-x-12 gap-y-8 sm:grid-cols-2">{children}</ol>;
}

function Step({
  number,
  title,
  children,
}: {
  number: number;
  title: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li>
      <span
        aria-hidden="true"
        className="mb-3 flex size-7 items-center justify-center rounded-full bg-gray-200 font-medium text-gray-700 text-sm tabular-nums"
      >
        {number}
      </span>
      <h3 className="font-medium text-gray-800">{title}</h3>
      <p className="mt-1 text-gray-500 leading-relaxed">{children}</p>
    </li>
  );
}

function Prose({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-prose space-y-4 text-gray-600 leading-relaxed sm:text-lg [&_strong]:font-medium [&_strong]:text-gray-800">
      {children}
    </div>
  );
}

export default async function Page(props: {
  params: Promise<{ locale: string }>;
}) {
  cacheLife("hours");
  const { locale } = await props.params;
  const { t, i18n } = await getTranslation(locale, "home");

  const labels: TimeZonePlannerLabels = {
    title: t("timeZonePlannerTitle", {
      ns: "home",
      defaultValue: "Find a time",
    }),
    date: t("timeZonePlannerDate", { ns: "home", defaultValue: "Date" }),
    duration: t("timeZonePlannerDuration", {
      ns: "home",
      defaultValue: "Duration",
    }),
    addCity: t("timeZonePlannerAddCity", {
      ns: "home",
      defaultValue: "Add city",
    }),
    searchCities: t("timeZonePlannerSearchCities", {
      ns: "home",
      defaultValue: "Search cities…",
    }),
    noCities: t("timeZonePlannerNoCities", {
      ns: "home",
      defaultValue: "No cities found",
    }),
    removeCity: t("timeZonePlannerRemoveCity", {
      ns: "home",
      defaultValue: "Remove city",
    }),
    customDuration: t("timeZonePlannerCustomDuration", {
      ns: "home",
      defaultValue: "Custom",
    }),
    customDurationGroup: t("timeZonePlannerCustomDurationGroup", {
      ns: "home",
      defaultValue: "Custom duration",
    }),
    customDurationError: t("timeZonePlannerCustomDurationError", {
      ns: "home",
      defaultValue: "Enter 5 minutes to 12 hours",
    }),
    customDurationMinutes: t("timeZonePlannerCustomDurationMinutes", {
      ns: "home",
      defaultValue: "minutes",
    }),
    customDurationHours: t("timeZonePlannerCustomDurationHours", {
      ns: "home",
      defaultValue: "hours",
    }),
    customDurationUnit: t("timeZonePlannerCustomDurationUnit", {
      ns: "home",
      defaultValue: "Unit",
    }),
    selectTime: t("timeZonePlannerSelectTime", {
      ns: "home",
      defaultValue: "Meeting time",
    }),
    worksForEveryone: t("timeZonePlannerWorksForEveryone", {
      ns: "home",
      defaultValue: "Works for everyone",
    }),
    worksForEveryoneAt: t("timeZonePlannerWorksForEveryoneAt", {
      ns: "home",
      defaultValue: "{time} in {city}",
      time: "{time}",
      city: "{city}",
    }),
    outsideHours: t("timeZonePlannerOutsideHours", {
      ns: "home",
      defaultValue: "Outside working hours for {names}",
      names: "{names}",
    }),
    copySummary: t("timeZonePlannerCopySummary", {
      ns: "home",
      defaultValue: "Copy times",
    }),
    copyLink: t("timeZonePlannerCopyLink", {
      ns: "home",
      defaultValue: "Copy link",
    }),
    addToGoogleCalendar: t("timeZonePlannerAddToGoogleCalendar", {
      ns: "home",
      defaultValue: "Add to Google Calendar",
    }),
    downloadIcs: t("timeZonePlannerDownloadIcs", {
      ns: "home",
      defaultValue: "Download ICS file",
    }),
    eventTitle: t("timeZonePlannerEventTitle", {
      ns: "home",
      defaultValue: "Meeting",
    }),
    meetingTime: t("timeZonePlannerMeetingTime", {
      ns: "home",
      defaultValue: "Meeting time: {time}",
      time: "{time}",
    }),
    durationLine: t("timeZonePlannerDurationLine", {
      ns: "home",
      defaultValue: "Duration: {duration}",
      duration: "{duration}",
    }),
    copied: t("timeZonePlannerCopied", { ns: "home", defaultValue: "Copied" }),
    to: t("timeZonePlannerTo", { ns: "home", defaultValue: "to" }),
    duration30: t("timeZonePlannerDuration30", {
      ns: "home",
      defaultValue: "30 minutes",
    }),
    duration45: t("timeZonePlannerDuration45", {
      ns: "home",
      defaultValue: "45 minutes",
    }),
    duration60: t("timeZonePlannerDuration60", {
      ns: "home",
      defaultValue: "1 hour",
    }),
    duration90: t("timeZonePlannerDuration90", {
      ns: "home",
      defaultValue: "1.5 hours",
    }),
    duration120: t("timeZonePlannerDuration120", {
      ns: "home",
      defaultValue: "2 hours",
    }),
  };

  return (
    <div className="divide-y">
      <Section>
        <h1 className="max-w-[700px] text-balance font-medium text-3xl text-gray-800 tracking-tight sm:text-[2.75rem]/none">
          <Trans
            t={t}
            i18n={i18n}
            ns="home"
            i18nKey="timeZonePlannerHeading"
            defaults="Time zone meeting planner"
          />
        </h1>
        <p className="mt-4 max-w-[680px] text-pretty text-base/6 text-gray-500 sm:text-lg sm:leading-relaxed">
          <Trans
            t={t}
            i18n={i18n}
            ns="home"
            i18nKey="timeZonePlannerIntro"
            defaults="Compare working hours across cities and find a meeting time that works for everyone. Drag the highlighted slot to see each person's local time, then copy the times into your invite."
          />
        </p>
        <div className="-mx-4 mt-8 border-y bg-white p-4 sm:mx-0 sm:mt-12 sm:rounded-2xl sm:border sm:p-8 sm:shadow-sm">
          <TimeZonePlanner locale={locale} labels={labels} />
        </div>
      </Section>

      <Section>
        <SectionHeading>
          <SectionTitle>
            <Trans
              t={t}
              i18n={i18n}
              ns="home"
              i18nKey="timeZonePlannerHowToTitle"
              defaults="How to schedule a meeting across time zones"
            />
          </SectionTitle>
          <SectionDescription>
            <Trans
              t={t}
              i18n={i18n}
              ns="home"
              i18nKey="timeZonePlannerHowToDescription"
              defaults="Finding a time for a team spread across continents takes four steps."
            />
          </SectionDescription>
        </SectionHeading>
        <SectionContent>
          <Steps>
            <Step
              number={1}
              title={
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="home"
                  i18nKey="timeZonePlannerStep1Title"
                  defaults="Add everyone's city"
                />
              }
            >
              {
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="home"
                  i18nKey="timeZonePlannerStep1"
                  defaults="Add a city for each person. Cities are more reliable than abbreviations like EST or CET, because a city knows its own daylight saving rules."
                />
              }
            </Step>
            <Step
              number={2}
              title={
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="home"
                  i18nKey="timeZonePlannerStep2Title"
                  defaults="Pick the date"
                />
              }
            >
              {
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="home"
                  i18nKey="timeZonePlannerStep2"
                  defaults="Choose the day of the meeting. Offsets change when clocks go forward or back, so the gap between two cities in March can differ from the gap in December."
                />
              }
            </Step>
            <Step
              number={3}
              title={
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="home"
                  i18nKey="timeZonePlannerStep3Title"
                  defaults="Find the overlap"
                />
              }
            >
              {
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="home"
                  i18nKey="timeZonePlannerStep3"
                  defaults="Darker cells are working hours, lighter ones are early mornings, evenings and nights. Drag the highlighted slot until the summary says it works for everyone."
                />
              }
            </Step>
            <Step
              number={4}
              title={
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="home"
                  i18nKey="timeZonePlannerStep4Title"
                  defaults="Share the times"
                />
              }
            >
              {
                <Trans
                  t={t}
                  i18n={i18n}
                  ns="home"
                  i18nKey="timeZonePlannerStep4"
                  defaults="Copy the times and paste them into your invite or chat, so everyone sees the meeting in their own local time. The page link also keeps your cities, date and time."
                />
              }
            </Step>
          </Steps>
        </SectionContent>
      </Section>

      <Section className="lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-center lg:gap-x-16">
        <div>
          <SectionHeading>
            <SectionTitle>
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerWorldClockTitle"
                defaults="World clock vs meeting planner"
              />
            </SectionTitle>
          </SectionHeading>
          <SectionContent>
            <Prose>
              <p>
                {
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="home"
                    i18nKey="timeZonePlannerWorldClock1"
                    defaults="A world clock tells you what time it is somewhere else right now. A meeting planner answers a different question: when is everyone awake and at work at the same time? Lining up each city's working hours on one timeline makes the overlap visible at a glance."
                  />
                }
              </p>
              <p>
                {
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="home"
                    i18nKey="timeZonePlannerWorldClock2"
                    defaults="Daylight saving time is where most scheduling mistakes happen. The United States and Europe change their clocks on different weekends, so for a few weeks each spring and autumn the usual gap shrinks or grows by an hour. Most of Asia and Africa never change their clocks, the southern hemisphere changes in the opposite direction, and London is only on UTC+0 in winter."
                  />
                }
              </p>
              <p>
                {
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="home"
                    i18nKey="timeZonePlannerWorldClock3"
                    defaults="This planner uses the time zone rules for the date you pick, so the offsets you see are the ones that will apply on the day."
                  />
                }
              </p>
            </Prose>
          </SectionContent>
        </div>
        <GlobeGraphic
          locale={locale}
          className="mx-auto mt-10 max-w-xs lg:mt-0 lg:max-w-md"
        />
      </Section>

      <SectionSplit>
        <SectionHeading>
          <SectionTitle>
            <Trans
              t={t}
              i18n={i18n}
              ns="home"
              i18nKey="timeZonePlannerTipsTitle"
              defaults="Tips for fair meetings across time zones"
            />
          </SectionTitle>
        </SectionHeading>
        <SectionContent>
          <Prose>
            <ul className="list-disc space-y-3 pl-5">
              <li>
                {
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="home"
                    i18nKey="timeZonePlannerTip1"
                    defaults="Name cities, not abbreviations. CST can mean Central Standard Time or China Standard Time, and IST is used in India, Ireland and Israel."
                  />
                }
              </li>
              <li>
                {
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="home"
                    i18nKey="timeZonePlannerTip2"
                    defaults="Rotate the inconvenient slot. If a recurring meeting always lands early for one region, alternate so the same people are not always on the late shift."
                  />
                }
              </li>
              <li>
                {
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="home"
                    i18nKey="timeZonePlannerTip3"
                    defaults="Keep it short when overlap is tight. A focused 30 minute meeting fits into a narrow window that a full hour would not."
                  />
                }
              </li>
              <li>
                {
                  <Trans
                    t={t}
                    i18n={i18n}
                    ns="home"
                    i18nKey="timeZonePlannerTip4"
                    defaults="Let people vote when no slot works. Offer a few options and let everyone pick the times that suit them instead of guessing for them."
                  />
                }
              </li>
            </ul>
          </Prose>
        </SectionContent>
      </SectionSplit>

      <div>
        <FaqSection
          locale={locale}
          title={
            <Trans
              t={t}
              i18n={i18n}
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
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq1"
                defaults="How do I find the best meeting time across time zones?"
              />
            }
          >
            {
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq1Answer"
                defaults="Add a city for each person, then drag the highlighted slot across the timeline. When every row sits inside working hours, the summary line tells you the time works for everyone."
              />
            }
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq2"
                defaults="Does the planner handle daylight saving time?"
              />
            }
          >
            {
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq2Answer"
                defaults="Yes. It uses the time zone rules for the date you pick, so if clocks change between now and your meeting, the times shown already account for it."
              />
            }
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq3"
                defaults="How many cities can I add?"
              />
            }
          >
            {
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq3Answer"
                defaults="Up to 12, and you can pick from more than 350 cities. If someone lives in a smaller town, choose the nearest city in the same time zone."
              />
            }
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq4"
                defaults="What counts as working hours?"
              />
            }
          >
            {
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq4Answer"
                defaults="Working hours are 9:00 to 17:00 in each person's local time. The cells just before and after are shaded lighter, so you can spot a slot that is a little early or late but still reasonable."
              />
            }
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq5"
                defaults="Can I share my plan?"
              />
            }
          >
            {
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq5Answer"
                defaults="Yes. The page link keeps your cities, date, duration and selected time, so you can send it to a colleague. You can also copy the times and paste them into an invite."
              />
            }
          </FaqItem>
          <FaqItem
            question={
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq6"
                defaults="What if there is no time that works for everyone?"
              />
            }
          >
            {
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerFaq6Answer"
                defaults="Pick a few options that are reasonable for most people and send them as a Rallly poll. Everyone votes for the times that suit them, and you choose the one with the most support."
              />
            }
          </FaqItem>
        </FaqSection>
        <Section className="sm:py-24">
          <Cta
            locale={locale}
            title={
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerCtaTitle"
                defaults="Still need everyone to agree?"
              />
            }
            description={
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="timeZonePlannerCtaDescription"
                defaults="Send a few options as a poll and let everyone vote for the times that suit them."
              />
            }
            buttonLabel={
              <Trans
                t={t}
                i18n={i18n}
                ns="home"
                i18nKey="createAPoll"
                defaults="Create a poll"
              />
            }
            hint={
              <Trans
                t={t}
                i18n={i18n}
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
    alternates: getAlternates({ locale, path }),
    title: {
      absolute: t("timeZonePlannerMetaTitle", {
        ns: "home",
        defaultValue:
          "Time zone meeting planner: find a time across cities | Rallly",
      }),
    },
    description: t("timeZonePlannerMetaDescription", {
      ns: "home",
      defaultValue:
        "Free time zone meeting planner. Line up working hours across cities, drag to find a time that suits everyone, and share it with one link.",
    }),
  };
}
