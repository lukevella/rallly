import { DEFAULT_SCRIPT_ID } from "@marsidev/react-turnstile";
import * as Sentry from "@sentry/nextjs";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reportCaptchaBlocked } from "@/lib/turnstile-report";
import { Turnstile } from "./turnstile";

vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

function failScript() {
  const script = document.getElementById(DEFAULT_SCRIPT_ID);
  expect(script).not.toBeNull();
  script?.dispatchEvent(new Event("error"));
}

afterEach(() => {
  cleanup();
  document.getElementById(DEFAULT_SCRIPT_ID)?.remove();
  vi.clearAllMocks();
});

describe("Turnstile", () => {
  it("calls onError each time a widget's script fails to load", () => {
    const onError = vi.fn(() =>
      reportCaptchaBlocked({ form: "rsvp", reason: "no_token" }),
    );

    const first = render(
      <Turnstile siteKey="key" language="en" onError={onError} />,
    );
    failScript();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      "Captcha blocked a submission",
      expect.objectContaining({
        tags: expect.objectContaining({
          turnstile_error_code: "script_load_failed",
        }),
      }),
    );

    // Reopening a dialog mounts a new widget, which loads the script again.
    first.unmount();
    render(<Turnstile siteKey="key" language="en" onError={onError} />);
    failScript();
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it("ignores a script that fails after the widget is gone", () => {
    const onError = vi.fn();
    const { unmount } = render(
      <Turnstile siteKey="key" language="en" onError={onError} />,
    );
    unmount();
    failScript();
    expect(onError).not.toHaveBeenCalled();
    expect(document.getElementById(DEFAULT_SCRIPT_ID)).toBeNull();
  });
});
