import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";

const pollId = "signed-out-response-spec";

test.describe("a response page left open after signing out", () => {
  test.beforeEach(async () => {
    await prisma.poll.deleteMany({ where: { id: pollId } });
    await prisma.poll.create({
      data: {
        id: pollId,
        title: "Signed out response",
        kind: "time",
        timeZone: "UTC",
        options: {
          create: {
            startTime: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
            duration: 60,
          },
        },
      },
    });
  });

  test.afterAll(async () => {
    await prisma.poll.deleteMany({ where: { id: pollId } });
  });

  test("deleting the response asks for a refresh", async ({
    page,
    context,
  }) => {
    await page.goto(`/invite/${pollId}`);
    await page.getByTestId("ballot-vote-picker").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitemradio", { name: "Yes", exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Name").fill("Anne");
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(
      page.getByRole("heading", { name: "Thanks, Anne" }),
    ).toBeVisible();
    await page.reload();

    await context.clearCookies();
    await page
      .getByRole("region", { name: "Status" })
      .getByRole("button", { name: "Delete response" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Delete your answers?" });
    await dialog.getByRole("button", { name: "Delete" }).click();

    await expect(dialog.getByRole("alert")).toHaveText(
      "We couldn't verify your session. Please refresh the page and try again.",
    );
    expect(await prisma.participant.count({ where: { pollId } })).toBe(1);
  });
});
