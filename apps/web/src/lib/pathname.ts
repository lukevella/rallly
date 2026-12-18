import { headers } from "next/headers";
import type { NextRequest } from "next/server";

const HEADER_NAME = "x-pathname";

export async function getPathname() {
  const headersList = await headers();
  return headersList.get(HEADER_NAME);
}

export function getHeadersWithPathname(req: NextRequest) {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set(HEADER_NAME, req.nextUrl.pathname);
  return requestHeaders;
}
