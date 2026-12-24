import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { InvitePage } from "./invite-page";

export class PollPage {
  constructor(
    public readonly page: Page,
    public readonly pollId: string,
  ) {}

  async openShareDialog() {
    const dialog = this.page.getByRole("dialog", { name: "Invite by email" });
    if (!(await dialog.isVisible())) {
      await this.page
        .getByRole("button", { name: "Invite by email" })
        .first()
        .click();
    }
    await expect(dialog).toBeVisible();
    return dialog;
  }

  async copyInviteLink() {
    // Both the quick action and the card's Copy button copy it.
    await this.page
      .getByRole("button", { name: "Copy invite link" })
      .first()
      .click();
    return (await this.page.evaluate(
      "navigator.clipboard.readText()",
    )) as string;
  }

  async gotoInvitePage() {
    const page = this.page;

    const inviteLink = await this.copyInviteLink();

    await page.goto(inviteLink);

    await page.waitForURL(inviteLink);
    return new InvitePage(page);
  }
}
