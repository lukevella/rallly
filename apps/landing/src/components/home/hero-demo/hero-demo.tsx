import {
  ArrowLeftIcon,
  ChartNoAxesColumnIcon,
  ClockIcon,
  DownloadIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  HouseIcon,
  LifeBuoyIcon,
  MapPinIcon,
  MegaphoneIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  UsersIcon,
} from "lucide-react";
import { cacheLife } from "next/cache";
import GoogleMeetIcon from "@/assets/google-meet.svg";
import MicrosoftTeamsIcon from "@/assets/microsoft-teams.svg";
import AshfordLogo from "@/assets/space-logos/ashford.svg";
import BrightwaterLogo from "@/assets/space-logos/brightwater.svg";
import HaldenLogo from "@/assets/space-logos/halden.svg";
import MaplewoodLogo from "@/assets/space-logos/maplewood.svg";
import MercerLoweLogo from "@/assets/space-logos/mercer-lowe.svg";
import RiversideRoversLogo from "@/assets/space-logos/riverside-rovers.svg";
import WestbrookLogo from "@/assets/space-logos/westbrook.svg";
import ZoomIcon from "@/assets/zoom.svg";
import { getTranslation } from "@/i18n/server";
import { BrowserChrome } from "./browser-chrome";
import {
  formatDemoParts,
  getDemoAnchor,
  getDemoDays,
  getInitials,
} from "./demo-data";
import { DemoWindow } from "./demo-frame";
import type { DemoConferencingProvider, DemoPresetName } from "./demo-presets";
import { demoSpaceNames, getDemoPreset } from "./demo-presets";
import type { ResultsDemoOption, ResultsDemoParticipant } from "./results-demo";
import { ResultsDemo } from "./results-demo";

// Few enough dates that the table reads at a glance on any screen. Every
// preset's unique all-yes date is the fifth, so it stays in.
const OPTION_COUNT = 5;

// The size the demo is laid out at before it is scaled to fit.
const DESIGN_WIDTH = 1200;
const DESIGN_HEIGHT = 800;

type SvgComponent = React.ComponentType<React.SVGProps<SVGSVGElement>>;

// Placeholder marks from logoipsum.com, one per space.
const spaceLogos: Record<DemoPresetName, SvgComponent> = {
  default: BrightwaterLogo,
  assistants: HaldenLogo,
  committee: AshfordLogo,
  sportsClub: RiversideRoversLogo,
  thesisDefense: WestbrookLogo,
  legal: MercerLoweLogo,
  iepMeeting: MaplewoodLogo,
};

// Brand names, so they stay untranslated, matching the app.
const conferencingProviders: Record<
  DemoConferencingProvider,
  { label: string; Icon: React.ComponentType<React.SVGProps<SVGSVGElement>> }
> = {
  meet: { label: "Google Meet", Icon: GoogleMeetIcon },
  teams: { label: "Microsoft Teams", Icon: MicrosoftTeamsIcon },
  zoom: { label: "Zoom", Icon: ZoomIcon },
};

// A presentational replica of the poll's results, deliberately decoupled from
// apps/web so the landing page can't be broken by app changes.
//
// The dates are derived from an anchor — the first Thursday at least a week
// out — and the whole demo is a pure function of it. Deriving the anchor first
// and passing it in as the cache key is what keeps hydration deterministic:
// the HTML and the RSC payload are produced from the same key, so they cannot
// be generated on opposite sides of the weekly rollover and disagree. Revalidating
// hourly keeps the rendered dates from trailing the rollover for long.
export const HeroDemo = async ({
  locale,
  preset = "default",
}: {
  locale: string;
  preset?: DemoPresetName;
}) => {
  "use cache";
  cacheLife("hours");
  return (
    <CachedDemo
      locale={locale}
      preset={preset}
      anchor={getDemoAnchor(new Date())}
    />
  );
};

const CachedDemo = async ({
  locale,
  preset,
  anchor,
}: {
  locale: string;
  preset: DemoPresetName;
  anchor: string;
}) => {
  "use cache";
  const { t } = await getTranslation<"home">(locale, "home");
  const demoPreset = getDemoPreset(t, preset);
  const days = getDemoDays(anchor, demoPreset.spacing);
  const format = formatDemoParts(locale);

  // Sorted by popularity, as the card says: most available first, then by
  // date.
  const order = Array.from({ length: OPTION_COUNT }, (_, index) => index)
    .map((index) => ({
      index,
      available: demoPreset.participants.filter(
        (participant) => participant.votes[index] !== "no",
      ).length,
    }))
    .sort((a, b) => b.available - a.available || a.index - b.index)
    .map(({ index }) => index);

  const chronological = days
    .flatMap((day) => day.options.map((option) => ({ day, option })))
    .slice(0, OPTION_COUNT);
  const options: ResultsDemoOption[] = order
    .map((index) => chronological[index])
    .map(({ day, option }) => ({
      id: option.start.toISOString(),
      month: format.month.format(day.date),
      weekday: format.weekday.format(day.date),
      day: format.dayOfMonth.format(day.date),
      time: format.time.format(option.start),
    }));

  const participants: ResultsDemoParticipant[] = demoPreset.participants.map(
    (participant, index) => ({
      name: participant.name,
      initials: getInitials(participant.name),
      votes: order.map((index) => participant.votes[index]),
      hasNote: index === 0,
    }),
  );

  const conferencing = demoPreset.conferencing
    ? conferencingProviders[demoPreset.conferencing]
    : undefined;

  return (
    // Laid out once at desktop size and scaled to the width it is given, so it
    // keeps its proportions on every screen. tan(atan2()) turns the ratio of
    // two lengths into the plain number scale() needs.
    <div
      aria-hidden="true"
      className="relative z-10 mx-auto w-full max-w-6xl [container-type:inline-size]"
    >
      <div
        className="relative w-full"
        style={{ aspectRatio: `${DESIGN_WIDTH} / ${DESIGN_HEIGHT}` }}
      >
        <div
          className="absolute top-0 left-0 flex origin-top-left flex-col [mask-image:linear-gradient(to_bottom,black_calc(100%-10rem),transparent)]"
          style={{
            width: DESIGN_WIDTH,
            height: DESIGN_HEIGHT,
            transform: `scale(tan(atan2(100cqw, ${DESIGN_WIDTH}px)))`,
          }}
        >
          <DemoWindow>
            <BrowserChrome url="app.rallly.co/polls/k3Xb9qLm/results" />
            <div className="flex min-h-0 flex-1 bg-gray-50 text-left text-sm">
              <DemoSidebar
                t={t}
                spaceName={demoSpaceNames[preset]}
                SpaceLogo={spaceLogos[preset]}
              />
              <div className="min-w-0 flex-1">
                <div className="flex h-12 items-center justify-between px-4">
                  <span className="flex items-center gap-2 text-gray-600">
                    <ArrowLeftIcon aria-hidden="true" className="size-4" />
                    {t("heroDemoPolls", { ns: "home", defaultValue: "Polls" })}
                  </span>
                  <span aria-hidden="true" className="flex items-center gap-2">
                    <span className="flex h-8 items-center gap-2 rounded-md border border-gray-200 bg-white px-3 text-gray-900 shadow-xs">
                      {t("heroDemoInvitePage", {
                        ns: "home",
                        defaultValue: "Invite page",
                      })}
                      <ExternalLinkIcon className="size-4" />
                    </span>
                    <span className="flex size-8 items-center justify-center text-gray-600">
                      <EllipsisIcon className="size-4" />
                    </span>
                  </span>
                </div>
                <div className="mx-auto w-full max-w-4xl pt-2 md:px-4">
                  <div className="truncate px-4 font-semibold text-2xl text-gray-900 tracking-tight">
                    {demoPreset.title}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 px-4 text-gray-500">
                    <span className="flex items-center gap-1.5">
                      <span className="size-1.5 rounded-full bg-green-500 ring-3 ring-green-500/20" />
                      {t("heroDemoStatusOpen", {
                        ns: "home",
                        defaultValue: "Open",
                      })}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <ClockIcon aria-hidden="true" className="size-4" />
                      1h
                    </span>
                    {demoPreset.location ? (
                      <span className="flex min-w-0 items-center gap-1.5">
                        <MapPinIcon
                          aria-hidden="true"
                          className="size-4 shrink-0"
                        />
                        <span className="truncate">{demoPreset.location}</span>
                      </span>
                    ) : null}
                    {conferencing ? (
                      <span className="flex items-center gap-1.5">
                        <conferencing.Icon
                          width={16}
                          height={16}
                          aria-hidden="true"
                        />
                        {conferencing.label}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="mt-4 border-gray-200 border-b">
                  <div className="mx-auto w-full max-w-4xl md:px-4">
                    <div aria-hidden="true" className="mx-4 flex gap-6">
                      <span className="-mb-px border-transparent border-b-2 py-3 text-gray-500">
                        {t("heroDemoTabOverview", {
                          ns: "home",
                          defaultValue: "Overview",
                        })}
                      </span>
                      <span className="-mb-px border-gray-900 border-b-2 py-3 text-gray-900">
                        {t("heroDemoTabResults", {
                          ns: "home",
                          defaultValue: "Results",
                        })}
                      </span>
                      <span className="-mb-px border-transparent border-b-2 py-3 text-gray-500">
                        {t("heroDemoTabActivity", {
                          ns: "home",
                          defaultValue: "Activity",
                        })}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mx-auto w-full max-w-4xl px-4 pt-5 pb-5 md:px-6">
                  <ResultsDemo
                    options={options}
                    participants={participants}
                    labels={{
                      responseCount: t("heroDemoResponseCount", {
                        ns: "home",
                        defaultValue:
                          "{count, plural, one {# response} other {# responses}}",
                        count: participants.length,
                      }),
                      sortPopularity: t("heroDemoSortPopularity", {
                        ns: "home",
                        defaultValue: "Popularity",
                      }),
                      sortDate: t("heroDemoSortDate", {
                        ns: "home",
                        defaultValue: "Date",
                      }),
                    }}
                  />
                  <div className="mt-8 flex items-start justify-between gap-4 px-1">
                    <div>
                      <div className="font-medium text-base text-gray-900">
                        {t("heroDemoExport", {
                          ns: "home",
                          defaultValue: "Export",
                        })}
                      </div>
                      <p className="mt-1 text-gray-500">
                        {t("heroDemoExportDescription", {
                          ns: "home",
                          defaultValue:
                            "Download every response as a CSV file to open in a spreadsheet.",
                        })}
                      </p>
                    </div>
                    <span
                      aria-hidden="true"
                      className="flex h-8 shrink-0 items-center gap-2 rounded-md border border-gray-200 bg-white px-3 text-gray-900 shadow-xs"
                    >
                      <DownloadIcon className="size-4" />
                      {t("heroDemoExportCsv", {
                        ns: "home",
                        defaultValue: "Export to CSV",
                      })}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </DemoWindow>
        </div>
      </div>
    </div>
  );
};

type HomeT = Awaited<ReturnType<typeof getTranslation<"home">>>["t"];

function SidebarItem({
  Icon,
  label,
}: {
  Icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <li className="flex items-center gap-3 rounded-md px-2 py-1.5 text-gray-900">
      <Icon className="size-4 text-gray-600" />
      {label}
    </li>
  );
}

// The app's sidebar: the space, quick actions, navigation and help links.
function DemoSidebar({
  t,
  spaceName,
  SpaceLogo,
}: {
  t: HomeT;
  spaceName: string;
  SpaceLogo: SvgComponent;
}) {
  return (
    <div
      aria-hidden="true"
      className="flex w-60 shrink-0 flex-col border-gray-200 border-r bg-gray-100/70 p-3"
    >
      <div className="flex items-start justify-between p-1">
        <span className="flex size-10 items-center justify-start">
          {/* At its own size, then scaled: the SVG loader drops viewBox, so
              setting a size would crop the mark instead of shrinking it. */}
          <SpaceLogo
            aria-hidden="true"
            className="shrink-0 origin-left scale-[0.8]"
          />
        </span>
        <span className="flex items-center gap-3 pt-2 text-gray-600">
          <PlusIcon className="size-4" />
          <SearchIcon className="size-4" />
          <span className="flex size-6 items-center justify-center rounded-full bg-indigo-100 font-medium text-[10px] text-indigo-700">
            SA
          </span>
        </span>
      </div>
      <div className="truncate px-1 pt-2 pb-4 text-gray-900">{spaceName}</div>
      <ul className="flex flex-col gap-0.5">
        <SidebarItem
          Icon={HouseIcon}
          label={t("heroDemoNavHome", { ns: "home", defaultValue: "Home" })}
        />
        <SidebarItem
          Icon={ChartNoAxesColumnIcon}
          label={t("heroDemoPolls", { ns: "home", defaultValue: "Polls" })}
        />
        <SidebarItem
          Icon={UsersIcon}
          label={t("heroDemoNavMembers", {
            ns: "home",
            defaultValue: "Members",
          })}
        />
      </ul>
      <ul className="mt-auto flex flex-col gap-0.5">
        <SidebarItem
          Icon={MegaphoneIcon}
          label={t("heroDemoNavFeedback", {
            ns: "home",
            defaultValue: "Send feedback",
          })}
        />
        <SidebarItem
          Icon={LifeBuoyIcon}
          label={t("heroDemoNavSupport", {
            ns: "home",
            defaultValue: "Support",
          })}
        />
        <SidebarItem
          Icon={SettingsIcon}
          label={t("heroDemoNavSettings", {
            ns: "home",
            defaultValue: "Settings",
          })}
        />
      </ul>
    </div>
  );
}
