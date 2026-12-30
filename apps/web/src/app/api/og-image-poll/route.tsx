import fs from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import * as z from "zod";
import { getInstanceBrandingConfig } from "@/features/branding/data";
import { getInstancePolicy } from "@/features/instance-policy/data";
import { hasRtlText } from "@/lib/rtl-text";
import Logo from "./logo-color.svg";

const schema = z.object({
  title: z.string().min(1),
  author: z.string().nullish(),
});

const regularFont = fs.readFileSync(
  path.join(process.cwd(), "public/static/fonts/inter-regular.ttf"),
);

const boldFont = fs.readFileSync(
  path.join(process.cwd(), "public/static/fonts/inter-bold.ttf"),
);

// The formats the image renderer can draw.
const iconTypes = ["image/png", "image/jpeg", "image/svg+xml"];

async function fetchIcon(url: string) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    const type = res.headers.get("content-type")?.split(";")[0].trim() ?? "";
    if (!res.ok || !iconTypes.includes(type)) {
      return null;
    }
    const data = Buffer.from(await res.arrayBuffer()).toString("base64");
    return `data:${type};base64,${data}`;
  } catch {
    // The preview still names the instance without its icon.
    return null;
  }
}

/** The instance's identity under white label, or null to show the default logo. */
async function getInstanceBrand() {
  const { spaceBrandingAllowed } = await getInstancePolicy();
  if (spaceBrandingAllowed) {
    return null;
  }
  const { appName, logoIcon } = await getInstanceBrandingConfig();
  return { name: appName, icon: await fetchIcon(logoIcon) };
}

/**
 * The image renderer has no right-to-left layout: it draws words or letters in
 * the wrong order, and most Arabic text makes it throw while the body streams.
 * Such text is left out; the page's Open Graph tags still carry it.
 */
function isDrawable(text: string) {
  return !hasRtlText(text);
}

function renderPreview({
  title,
  author,
  brand,
}: {
  title: string;
  author?: string | null;
  brand: { name: string; icon: string | null } | null;
}) {
  return new ImageResponse(
    <div tw="flex relative flex-col bg-gray-100 w-full h-full px-[80px] py-[70px] items-start justify-center">
      <div tw="h-full flex flex-col w-full justify-start">
        <div tw="flex justify-between items-center w-full">
          {brand ? (
            <div tw="flex items-center">
              {brand.icon ? (
                // biome-ignore lint/performance/noImgElement: rendered to a PNG, not the DOM
                <img
                  src={brand.icon}
                  alt=""
                  width={81}
                  height={81}
                  tw="mr-6 rounded-xl"
                  style={{ objectFit: "contain" }}
                />
              ) : null}
              {isDrawable(brand.name) ? (
                <div
                  tw="text-gray-800 text-[44px] font-semibold tracking-tight"
                  style={{
                    display: "block",
                    maxWidth: 700,
                    overflow: "hidden",
                    whiteSpace: "nowrap",
                    textOverflow: "ellipsis",
                  }}
                >
                  {brand.name}
                </div>
              ) : null}
            </div>
          ) : (
            <Logo height={81} width={370} />
          )}
          <div tw="flex text-gray-800 text-3xl tracking-tight font-semibold">
            <span tw="bg-gray-200 px-6 py-3 rounded-full">Invite</span>
          </div>
        </div>
        <div tw="relative flex w-full flex-col mt-auto">
          {author && isDrawable(author) ? (
            <div
              tw="flex text-gray-500 text-[48px] w-[1040px] overflow-hidden"
              style={{
                width: 1000,
                whiteSpace: "nowrap",
                textOverflow: "ellipsis",
              }}
            >
              By {author}
            </div>
          ) : null}
          {isDrawable(title) ? (
            <div
              tw="flex mt-3 text-[64px] font-semibold w-[1040px] overflow-hidden"
              style={{
                whiteSpace: "nowrap",
                textOverflow: "ellipsis",
              }}
            >
              {title}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
      fonts: [
        {
          name: "Inter",
          data: regularFont,
          weight: 400,
        },
        {
          name: "Inter",
          data: boldFont,
          weight: 700,
        },
      ],
      headers: {
        // An operator can change their branding, and the URL stays the same.
        "Cache-Control": brand
          ? "public, max-age=3600"
          : "public, max-age=31536000, immutable",
        "Content-Type": "image/png",
      },
    },
  );
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const parsed = schema.safeParse({
    title: searchParams.get("title"),
    author: searchParams.get("author"),
  });

  if (!parsed.success) {
    return new Response("Invalid parameters", { status: 400 });
  }

  const { title, author } = parsed.data;
  const brand = await getInstanceBrand();

  if (!brand?.icon) {
    return renderPreview({ title, author, brand });
  }

  // A corrupt icon only fails while the body streams, after the response has
  // been returned. Finish the image first so it can be drawn without the icon.
  try {
    const preview = renderPreview({ title, author, brand });
    return new Response(await preview.arrayBuffer(), {
      headers: preview.headers,
    });
  } catch {
    return renderPreview({ title, author, brand: { ...brand, icon: null } });
  }
}
