import * as Sentry from "@sentry/nextjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearTurnstileError,
  isCaptchaRejection,
  recordTurnstileError,
  recordTurnstileSuccess,
  reportCaptchaBlocked,
  shouldReportTurnstileError,
} from "./turnstile-report";

vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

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

describe("reportCaptchaBlocked", () => {
  beforeEach(() => {
    clearTurnstileError();
    vi.clearAllMocks();
  });

  function expectErrorCode(code: string) {
    expect(Sentry.captureMessage).toHaveBeenCalledExactlyOnceWith(
      "Captcha blocked a submission",
      expect.objectContaining({
        tags: expect.objectContaining({ turnstile_error_code: code }),
      }),
    );
  }

  it("keeps the error that came before a rejected token", () => {
    recordTurnstileError("600010");
    recordTurnstileSuccess("token-a");
    reportCaptchaBlocked({
      form: "login",
      reason: "rejected",
      captchaToken: "token-a",
    });
    expectErrorCode("600010");
  });

  it("does not describe a rejected token with a newer widget's error", () => {
    recordTurnstileSuccess("token-b");
    recordTurnstileError("300010");
    reportCaptchaBlocked({
      form: "rsvp",
      reason: "rejected",
      captchaToken: "token-b",
    });
    expectErrorCode("none");
  });

  it("uses the widget's current error when there is no token", () => {
    recordTurnstileError("300010");
    reportCaptchaBlocked({ form: "login", reason: "no_token" });
    expectErrorCode("300010");
  });
});
