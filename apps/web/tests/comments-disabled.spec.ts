import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { fromNow } from "./test-utils";

async function openCommentForm(page: Page, pollId: string) {
  await prisma.poll.create({
    data: {
      id: pollId,
      title: "Comments Meetup",
      kind: "time",
      timeZone: "UTC",
      disableComments: false,
      options: {
        create: { startTime: fromNow({ days: 1 }), duration: 60 },
      },
    },
  });
  await page.goto(`/invite/${pollId}`);
  await page.getByRole("button", { name: /^(\d+ )?Comments?$/ }).click();
  const sheet = page.getByRole("dialog", { name: "Comments" });
  await sheet.getByRole("textbox", { name: "Your name" }).fill("Test user");
  await sheet
    .getByRole("textbox", { name: "Write a comment…" })
    .fill("This is a comment!");
  return sheet;
}

// The comment UI is hidden when the host turns comments off. That is a
// presentation choice; these tests pin the server-side rule behind it, so a
// page that still shows the composer cannot write past the setting.
test.describe("comments disabled", () => {
  let pollId: string;

  test.beforeEach(() => {
    pollId = `comments-disabled-${randomUUID()}`;
  });

  test.afterEach(async () => {
    await prisma.poll.deleteMany({ where: { id: pollId } });
  });

  test("the action rejects a comment once comments are turned off", async ({
    page,
  }) => {
    const sheet = await openCommentForm(page, pollId);

    // Turned off behind the page's back: the composer stays on screen.
    await prisma.poll.update({
      where: { id: pollId },
      data: { disableComments: true },
    });

    await sheet.getByRole("button", { name: "Add comment" }).click();
    await expect(
      page.getByText("Comments are turned off for this poll.").first(),
    ).toBeVisible();
    await expect(sheet.getByText("Your comment has been added")).toHaveCount(0);
    expect(await prisma.comment.count({ where: { pollId } })).toBe(0);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: /Comments?$/ })).toHaveCount(
      0,
    );
  });

  test("the action still accepts a comment when comments are on", async ({
    page,
  }) => {
    const sheet = await openCommentForm(page, pollId);

    await sheet.getByRole("button", { name: "Add comment" }).click();
    await expect(
      sheet.getByTestId("comment").getByText("This is a comment!"),
    ).toBeVisible();
    expect(await prisma.comment.count({ where: { pollId } })).toBe(1);
  });
});
