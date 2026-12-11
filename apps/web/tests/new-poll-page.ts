import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { PollPage } from "./poll-page";

export class NewPollPage {
  constructor(public readonly page: Page) {}

  async goto() {
    await this.page.goto("/new");
  }

  async create({
    name,
    enableComments,
    allDay,
    requireEmail = false,
    disableTimeZoneConversion,
    recoveryEmail = "organizer@example.com",
  }: {
    name: string;
    enableComments?: boolean;
    /** Creates a date poll rather than the default time poll. */
    allDay?: boolean;
    /**
     * Keeps the default of requiring a participant email. Off unless asked
     * for, so specs can respond with just a name.
     */
    requireEmail?: boolean;
    /** Turns off automatic time zone conversion, so everyone starts in the poll's zone. */
    disableTimeZoneConversion?: boolean;
    /** What a guest gives as their recovery email. */
    recoveryEmail?: string;
  }): Promise<PollPage> {
    const page = this.page;

    await page.getByLabel(/title|event/i).fill(name);

    // A click that lands before React hydrates is dropped, so retry until the
    // field shows.
    const locationField = page.getByLabel("Location", { exact: true });
    await expect(async () => {
      await page
        .getByRole("button", { name: "Add location" })
        .click({ timeout: 2000 });
      await expect(locationField).toBeVisible({ timeout: 2000 });
    }).toPass();
    await locationField.fill("Online");

    // The description is a rich text editor revealed on demand, so open it, then
    // type into its contenteditable (fill() doesn't work on contenteditable).
    // A click that lands before React hydrates focuses the button natively but
    // drops the onClick, so retry until the editor actually mounts.
    const description = page.locator('#description[contenteditable="true"]');
    await expect(async () => {
      await page
        .getByRole("button", { name: /add description/i })
        .click({ timeout: 2000 });
      await expect(description).toBeVisible({ timeout: 2000 });
    }).toPass();
    await description.click();
    await description.pressSequentially(
      "Hey everyone, what time can you meet?",
    );

    await page.getByTitle("Next month").click();

    await page.getByText("5", { exact: true }).first().click();
    await page.getByText("7", { exact: true }).first().click();
    await page.getByText("10", { exact: true }).first().click();
    await page.getByText("15", { exact: true }).first().click();

    if (allDay) {
      await page.getByTestId("all-day-option").click();
    }

    if (disableTimeZoneConversion) {
      const conversion = page.getByRole("switch", {
        name: "Automatic time zone conversion",
      });
      await expect(conversion).toBeChecked();
      await conversion.click();
      await expect(conversion).not.toBeChecked();
    }

    const requireEmailSwitch = page.getByRole("switch", {
      name: /require email/i,
    });
    await expect(requireEmailSwitch).toBeChecked();
    if (!requireEmail) {
      await requireEmailSwitch.click();
      await expect(requireEmailSwitch).not.toBeChecked();
    }

    if (enableComments) {
      // Comments are off by default; opt in to the legacy comments setting
      await page.getByRole("switch", { name: /comments/i }).click();
    }

    await page.getByRole("button", { name: /^create poll$/i }).click();

    // Guests are asked for a recovery email before the poll is created.
    const recovery = page.getByRole("dialog", {
      name: "Keep access to your poll",
    });

    // Signed in hosts land on the poll's page; guests get the poll created
    // dialog, whose invite link ends in the new poll's id. Tests continue as
    // the guest on the legacy page, which a guest can still open directly.
    // Creating can take a while on a cold dev server.
    const dialog = page.getByRole("dialog", { name: "Poll created" });
    const pollPageUrl = /\/polls\/([^/?#]+)$/;
    let recoverySubmitted = false;
    await expect(async () => {
      if (!recoverySubmitted && (await recovery.isVisible())) {
        recoverySubmitted = true;
        await recovery.getByLabel("Recovery email").fill(recoveryEmail);
        await recovery.getByRole("button", { name: "Create poll" }).click();
      }
      expect(
        pollPageUrl.test(new URL(page.url()).pathname) ||
          (await dialog.isVisible()),
      ).toBe(true);
    }).toPass({ timeout: 30_000 });

    let pollId = new URL(page.url()).pathname.match(pollPageUrl)?.[1];
    if (!pollId) {
      const inviteLink = await dialog
        .getByText(/\/invite\/[^/?\s]+$/)
        .textContent();
      pollId = inviteLink?.trim().split("/").pop();
      await expect(
        dialog.getByRole("link", { name: "Log in to manage" }),
      ).toHaveAttribute(
        "href",
        `/login?redirectTo=${encodeURIComponent(`/polls/${pollId}`)}`,
      );
    }
    if (!pollId) {
      throw new Error("Couldn't tell which poll was created");
    }
    if (!pollPageUrl.test(new URL(page.url()).pathname)) {
      await page.goto(`/poll/${pollId}`);
    }
    return new PollPage(page);
  }
}
