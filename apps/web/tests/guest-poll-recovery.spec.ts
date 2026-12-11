import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { NewPollPage } from "./new-poll-page";
import { createUserInDb, loginWithEmail } from "./test-utils";

test.describe("guest poll recovery", () => {
  test("a guest must give an email to create a poll", async ({ page }) => {
    await page.goto("/new");
    await page.getByLabel(/title|event/i).fill("Email required");
    await page.getByTitle("Next month").click();
    await page.getByText("5", { exact: true }).first().click();
    await page.getByRole("button", { name: /^create poll$/i }).click();
    await expect(page.getByText("“Recovery email” is required")).toBeVisible();

    await page
      .getByLabel("Recovery email")
      .fill(" Guest.Organizer@Example.com ");
    await page.getByRole("button", { name: /^create poll$/i }).click();
    const dialog = page.getByRole("dialog", { name: "Poll created" });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    const inviteLink = await dialog
      .getByText(/\/invite\/[^/?\s]+$/)
      .textContent();
    const pollId = inviteLink?.trim().split("/").pop() ?? "";

    const poll = await prisma.poll.findUniqueOrThrow({ where: { id: pollId } });
    expect(poll.recoveryEmail).toBe("guest.organizer@example.com");
    await prisma.poll.deleteMany({ where: { id: pollId } });
  });

  test("a signed in user is not asked for an email", async ({ page }) => {
    const email = `recovery-signed-in-${randomUUID()}@example.com`;
    await createUserInDb({ email, name: "Signed In Host" });
    await loginWithEmail(page, { email });
    await new NewPollPage(page).goto();
    await expect(page.getByLabel(/title|event/i)).toBeVisible();
    await expect(page.getByLabel("Recovery email")).toHaveCount(0);
    await prisma.user.deleteMany({ where: { email } });
  });
});
