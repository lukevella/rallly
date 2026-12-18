import { Effect } from "effect";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getStripe } from "@/features/billing/service";
import { createLicenseCheckoutSession } from "@/features/licensing/mutations";
import { licenseCheckoutProductSchema } from "@/features/licensing/schema";
import { runEffect } from "@/lib/effect/run";

export async function GET(request: NextRequest) {
  const parsed = licenseCheckoutProductSchema.safeParse(
    request.nextUrl.searchParams.get("product"),
  );

  if (!parsed.success) {
    return NextResponse.json({ error: "Unknown product" }, { status: 400 });
  }

  const result = await runEffect(
    createLicenseCheckoutSession({
      product: parsed.data,
      stripe: getStripe(),
    }).pipe(
      Effect.catchTag("LicenseCheckoutError", ({ message }) =>
        Effect.succeed({ error: message }),
      ),
    ),
  );

  if ("url" in result) {
    return NextResponse.redirect(result.url, 303);
  }

  return NextResponse.json({ error: result.error }, { status: 500 });
}
