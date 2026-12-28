import { describe, expect, it } from "vitest";
import {
  isCaptchaRejection,
  shouldReportTurnstileError,
} from "./turnstile-report";

describe("shouldReportTurnstileError", () => {
  it.each([
    "300010",
    "300030",
    "300031",
    "600010",
    "110600",
    "110620",
    "200100",
  ])("ignores %s, which the visitor's environment causes", (code) => {
    expect(shouldReportTurnstileError(code, "app.rallly.co")).toBe(false);
  });

  it.each([
    "110100",
    "110110",
    "110200",
    "200500",
    "400020",
    "400070",
  ])("reports %s", (code) => {
    expect(shouldReportTurnstileError(code, "app.rallly.co")).toBe(true);
  });

  it("ignores an unauthorized domain on deployment URLs only", () => {
    expect(shouldReportTurnstileError("110200", "app-x.vercel.app")).toBe(
      false,
    );
    expect(shouldReportTurnstileError("400020", "app-x.vercel.app")).toBe(true);
  });
});

describe("isCaptchaRejection", () => {
  it("separates captcha rejections from other send errors", () => {
    expect(isCaptchaRejection("VERIFICATION_FAILED")).toBe(true);
    expect(isCaptchaRejection("EMAIL_BLOCKED")).toBe(false);
    expect(isCaptchaRejection(undefined)).toBe(false);
  });
});
