import { ImageResponse } from "next/og";
import { getTranslation } from "@/i18n/server";
import {
  latinOgFonts,
  loadOgFonts,
  logoSrc,
  ogImageSize,
} from "@/lib/og-image";

export const alt = "Rallly: Find the best time to meet";
export const size = ogImageSize;
export const contentType = "image/png";

const englishCopy = {
  title: "Find the best time to meet",
  description:
    "Create a poll, share the link, and let everyone vote on the times that work. It's free and nobody needs an account.",
};

export default async function Image(props: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await props.params;
  const { t } = await getTranslation(locale, "home");

  let title = t("headline", {
    defaultValue: englishCopy.title,
    ns: "home",
  });
  let description = t("subheading", {
    defaultValue: englishCopy.description,
    ns: "home",
  });

  let fonts = await loadOgFonts(title + description);
  if (!fonts) {
    title = englishCopy.title;
    description = englishCopy.description;
    fonts = latinOgFonts();
  }

  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: "#fafafa",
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
          justifyContent: "space-between",
          alignItems: "flex-start",
          padding: 80,
        }}
      >
        {/** biome-ignore lint/performance/noImgElement: satori renders plain img elements */}
        <img alt="Rallly" src={logoSrc} height={64} />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              fontSize: 64,
              fontWeight: 700,
              color: "#27272a",
              letterSpacing: "-0.025em",
              lineHeight: 1.2,
            }}
          >
            {title}
          </div>
          <div
            style={{
              marginTop: 24,
              maxWidth: 960,
              fontSize: 30,
              color: "#71717a",
              lineHeight: 1.5,
            }}
          >
            {description}
          </div>
        </div>
      </div>
    </div>,
    { ...size, fonts },
  );
}
