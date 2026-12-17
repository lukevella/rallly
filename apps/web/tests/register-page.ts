import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

import { getCode } from "@rallly/test-helpers";

/**
 * Registration happens through the combined login flow: an email that
 * doesn't have an account gets one created on OTP verification, followed by
 * name onboarding.
 */
export class RegisterPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto("/login");
    await this.page.getByRole("heading", { name: "Welcome" }).first().waitFor();
  }

  async register({ name, email }: { name: string; email: string }) {
    // The login form is visible before React has hydrated it, so input that
    // lands too early can be silently lost. Retry until the next screen
    // appears. The OTP is reused across resends (resendStrategy: "reuse"),
    // so submitting more than once is safe.
    await expect(async () => {
      const verifyHeading = this.page.getByRole("heading", {
        name: "Check your email",
      });
      // A previous attempt may have submitted successfully with the
      // navigation landing only after its wait expired — the login form is
      // gone at that point, so don't try to fill it again.
      if (await verifyHeading.isVisible()) {
        return;
      }
      // Bounded: the navigation can still land after the check above, and
      // an unbounded fill would wait for the missing form until the test
      // times out.
      await this.page
        .getByPlaceholder("jessie.smith@example.com")
        .fill(email, { timeout: 5000 });
      await this.page
        .getByRole("button", { name: "Continue with email" })
        .click({ timeout: 5000 });
      await verifyHeading.waitFor({ timeout: 5000 });
    }).toPass();

    // Handle verification code
    const code = await getCode(email);
    await this.page
      .getByRole("textbox", { name: "Verification code" })
      .fill(code);

    // New accounts have no name and go through onboarding: profile, then
    // space (personal is preselected).
    await this.page
      .getByRole("heading", { name: "Welcome to Rallly" })
      .waitFor();

    // Each step is reached via a navigation, so like the login form it can
    // be visible before React hydrates it: a fill can be wiped when the
    // controlled input hydrates and a click can land before the submit
    // handler is attached. Retry until we leave setup. Every step is
    // idempotent, so re-submitting is safe.
    await expect(async () => {
      const { pathname } = new URL(this.page.url());
      if (!pathname.startsWith("/setup")) {
        return;
      }
      if (pathname === "/setup/profile") {
        await this.page.getByPlaceholder("Jessie Smith").fill(name);
        await this.page
          .getByRole("button", { name: "Continue", exact: true })
          .click();
      } else if (pathname === "/setup/space") {
        await this.page.getByRole("button", { name: "Get started" }).click();
      }
      await this.page.waitForURL((url) => url.pathname !== pathname, {
        timeout: 5000,
      });
      throw new Error("Still in setup");
    }).toPass();
  }
}
