import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getStripe } from "@/features/billing/service";
import { createLicenseCheckoutSession } from "@/features/licensing/mutations";
import { licenseCheckoutProductSchema } from "@/features/licensing/schema";

export async function GET(request: NextRequest) {
  const parsed = licenseCheckoutProductSchema.safeParse(
    request.nextUrl.searchParams.get("product"),
  );

  if (!parsed.success) {
    return NextResponse.json({ error: "Unknown product" }, { status: 400 });
  }

  const result = await createLicenseCheckoutSession({
    product: parsed.data,
    stripe: getStripe(),
  });

  if ("url" in result) {
    return NextResponse.redirect(result.url, 303);
  }

  return NextResponse.json({ error: result.error }, { status: 500 });
}
