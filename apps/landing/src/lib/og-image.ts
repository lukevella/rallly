import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ImageResponse } from "next/og";

type Fonts = NonNullable<
  NonNullable<ConstructorParameters<typeof ImageResponse>[1]>["fonts"]
>;

const publicDir = join(process.cwd(), "public");

const [regularFont, semiboldFont, boldFont, logo] = await Promise.all([
  readFile(join(publicDir, "static/fonts/inter-regular.ttf")),
  readFile(join(publicDir, "static/fonts/inter-semibold.ttf")),
  readFile(join(publicDir, "static/fonts/inter-bold.ttf")),
  readFile(join(publicDir, "static/images/logo-color.svg")),
]);

export const ogImageSize = { width: 1200, height: 630 };

export const logoSrc = `data:image/svg+xml;base64,${logo.toString("base64")}`;

const CJK_PATTERN = /[⺀-鿿豈-﫿]/;

// The bundled Inter files cover Latin and Cyrillic but not CJK, so locales
// like zh need a subset fetched from Google Fonts for exactly the glyphs
// being rendered. Google serves truetype when the request has no browser UA.
async function loadCjkFont(text: string, weight: 400 | 700) {
  const cssUrl = `https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@${weight}&text=${encodeURIComponent(text)}`;
  const cssResponse = await fetch(cssUrl);
  if (!cssResponse.ok) {
    throw new Error(`Failed to load font css: ${cssResponse.status}`);
  }
  const css = await cssResponse.text();
  const url = css.match(
    /src:\s*url\((.+?)\)\s*format\(['"]?(?:opentype|truetype)['"]?\)/,
  )?.[1];
  if (!url) {
    throw new Error("No truetype font in Google Fonts response");
  }
  const fontResponse = await fetch(url);
  if (!fontResponse.ok) {
    throw new Error(`Failed to load font: ${fontResponse.status}`);
  }
  return fontResponse.arrayBuffer();
}

/**
 * Inter, plus a CJK subset when the text needs one. Null when that subset
 * cannot be loaded, so the caller can fall back to English copy.
 */
export async function loadOgFonts(text: string): Promise<Fonts | null> {
  const fonts = latinOgFonts();
  if (!CJK_PATTERN.test(text)) {
    return fonts;
  }
  try {
    const [cjkRegular, cjkBold] = await Promise.all([
      loadCjkFont(text, 400),
      loadCjkFont(text, 700),
    ]);
    fonts.push(
      { name: "Noto Sans SC", data: cjkRegular, weight: 400 },
      { name: "Noto Sans SC", data: cjkBold, weight: 700 },
    );
    return fonts;
  } catch {
    return null;
  }
}

/** Inter only, for English fallback copy */
export function latinOgFonts(): Fonts {
  return [
    { name: "Inter", data: regularFont, weight: 400 },
    { name: "Inter", data: semiboldFont, weight: 600 },
    { name: "Inter", data: boldFont, weight: 700 },
  ];
}
