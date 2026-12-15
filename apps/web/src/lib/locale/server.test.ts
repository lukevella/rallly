import { NextRequest, NextResponse } from "next/server";
import { describe, expect, it } from "vitest";
import { LOCALE_COOKIE_NAME } from "./constants";
import { setLocaleCookie } from "./server";

const setCookies = (method: string) => {
  const req = new NextRequest("https://app.rallly.co/login", { method });
  const res = NextResponse.next();
  setLocaleCookie(req, res, "de");
  return res;
};

describe("setLocaleCookie", () => {
  it("stores the locale on a page request", () => {
    expect(setCookies("GET").cookies.get(LOCALE_COOKIE_NAME)?.value).toBe("de");
  });

  // Next reads this header as cookies the server action modified.
  it("sets nothing on a server action request", () => {
    const res = setCookies("POST");
    expect(res.cookies.getAll()).toHaveLength(0);
    expect(res.headers.get("x-middleware-set-cookie")).toBeNull();
  });
});
