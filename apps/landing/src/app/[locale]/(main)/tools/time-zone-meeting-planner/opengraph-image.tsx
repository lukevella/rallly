import { ImageResponse } from "next/og";
import { getTranslation } from "@/i18n/server";
import {
  latinOgFonts,
  loadOgFonts,
  logoSrc,
  ogImageSize,
} from "@/lib/og-image";

export const alt = "Time zone meeting planner by Rallly";
export const size = ogImageSize;
export const contentType = "image/png";

const englishCopy = {
  title: "Time zone meeting planner",
  worksForEveryone: "Works for everyone",
};

// A slot inside working hours in every city, read off New York's day
const rows = [
  { city: "New York", offset: -5 },
  { city: "London", offset: 0 },
  { city: "Berlin", offset: 1 },
];
const SLOT_HOUR = 9;
const ANCHOR_OFFSET = -5;

function cellColor(hour: number) {
  if (hour >= 9 && hour < 17) {
    return "#e4e4e7";
  }
  if (hour >= 7 && hour < 22) {
    return "#f4f4f5";
  }
  return "#fafafa";
}

function formatUtcOffset(offset: number) {
  if (offset === 0) {
    return "UTC+0";
  }
  return `UTC${offset > 0 ? "+" : "−"}${Math.abs(offset)}`;
}

function formatSlotTimes(locale: string) {
  const format = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return rows.map(({ offset }) =>
    format.format(
      new Date(Date.UTC(2027, 0, 12, SLOT_HOUR + offset - ANCHOR_OFFSET)),
    ),
  );
}

export default async function Image(props: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await props.params;
  const { t } = await getTranslation(locale, "home");

  let title = t("timeZonePlannerHeading", {
    ns: "home",
    defaultValue: englishCopy.title,
  });
  let worksForEveryone = t("timeZonePlannerWorksForEveryone", {
    ns: "home",
    defaultValue: englishCopy.worksForEveryone,
  });

  // Formatted up front: some locales put words in the time (上午 in zh-Hant),
  // so the font subset has to cover them too
  let times = formatSlotTimes(locale);

  let fonts = await loadOgFonts(title + worksForEveryone + times.join(""));
  if (!fonts) {
    title = englishCopy.title;
    worksForEveryone = englishCopy.worksForEveryone;
    times = formatSlotTimes("en");
    fonts = latinOgFonts();
  }

  // Longer translations take two lines at a smaller size, so the gaps around
  // the title shrink to keep the last row above the bottom edge
  const longTitle = title.length > 30;

  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: "#fafafa",
        fontFamily: "Inter, Noto Sans SC",
      }}
    >
      <div
        style={{
          height: 12,
          backgroundImage: "linear-gradient(to right, #6366f1, #8b5cf6)",
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flexGrow: 1,
          // The card runs off the bottom edge, like a crop of the real planner
          padding: "44px 64px 0",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {/** biome-ignore lint/performance/noImgElement: satori renders plain img elements */}
          <img alt="Rallly" src={logoSrc} height={44} />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              fontSize: 24,
              color: "#3f3f46",
            }}
          >
            <div
              style={{
                width: 14,
                height: 14,
                borderRadius: 7,
                backgroundColor: "#16a34a",
                marginRight: 10,
              }}
            />
            {worksForEveryone}
          </div>
        </div>
        <div
          style={{
            marginTop: longTitle ? 48 : 76,
            fontSize: longTitle ? 44 : 56,
            fontWeight: 700,
            color: "#27272a",
            letterSpacing: "-0.025em",
            lineHeight: 1.1,
          }}
        >
          {title}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            // Keeps its full height so the edge crops it instead of squashing it
            flexShrink: 0,
            marginTop: longTitle ? 32 : 56,
            // Extra room below the last row puts the card's bottom edge
            // outside the image
            padding: "28px 32px 160px",
            backgroundColor: "#ffffff",
            border: "1px solid #e4e4e7",
            borderRadius: 24,
            boxShadow: "0 1px 2px rgba(0, 0, 0, 0.05)",
          }}
        >
          {rows.map(({ city, offset }, index) => {
            const shift = offset - ANCHOR_OFFSET;
            return (
              <div
                key={city}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  marginTop: index === 0 ? 0 : 18,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    justifyContent: "space-between",
                    marginBottom: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "baseline" }}>
                    <div style={{ fontSize: 24, color: "#27272a" }}>{city}</div>
                    <div
                      style={{ fontSize: 18, color: "#71717a", marginLeft: 12 }}
                    >
                      {formatUtcOffset(offset)}
                    </div>
                  </div>
                  <div
                    style={{
                      fontSize: 28,
                      fontWeight: 600,
                      color: "#27272a",
                      letterSpacing: "-0.02em",
                    }}
                  >
                    {times[index]}
                  </div>
                </div>
                <div style={{ display: "flex", position: "relative" }}>
                  {Array.from({ length: 24 }, (_, hour) => (
                    <div
                      // biome-ignore lint/suspicious/noArrayIndexKey: one cell per hour, positional
                      key={hour}
                      style={{
                        flexGrow: 1,
                        height: 34,
                        marginLeft: hour === 0 ? 0 : 3,
                        borderRadius: 6,
                        backgroundColor: cellColor((hour + shift + 24) % 24),
                      }}
                    />
                  ))}
                  <div
                    style={{
                      position: "absolute",
                      top: -2,
                      bottom: -2,
                      left: `${(SLOT_HOUR / 24) * 100}%`,
                      width: `${100 / 24}%`,
                      border: "3px solid #16a34a",
                      borderRadius: 8,
                      backgroundColor: "rgba(22, 163, 74, 0.12)",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    { ...size, fonts },
  );
}
