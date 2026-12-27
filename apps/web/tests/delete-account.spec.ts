import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { createUserInDb, loginWithEmail } from "./test-utils";

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

async function createUser(name: string) {
  const email = `${name}-${runId}@example.com`;
  const user = await createUserInDb({ email, name });
  createdUserIds.push(user.id);
  return { id: user.id, email };
}

test.afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

test("deletes the account immediately once the email is confirmed", async ({
  page,
}) => {
  const user = await createUser("delete-now");
  await loginWithEmail(page, { email: user.email });
  await page.goto("/settings/profile");
  await page.getByRole("button", { name: "Delete account" }).click();

  const dialog = page.getByRole("dialog");
  const input = dialog.getByPlaceholder(user.email);
  const confirm = dialog.getByRole("button", { name: "Delete account" });

  await input.fill("someone-else@example.com");
  await confirm.click();
  await expect(
    dialog.getByText("Email does not match the account email"),
  ).toBeVisible();
  expect(await prisma.user.count({ where: { id: user.id } })).toBe(1);

  await input.fill(user.email);
  await confirm.click();
  await expect
    .poll(() => prisma.user.count({ where: { id: user.id } }))
    .toBe(0);
  expect(await prisma.space.count({ where: { ownerId: user.id } })).toBe(0);
  await page.waitForURL(/\/login/);
});

test("lets an account that was already scheduled cancel its deletion", async ({
  page,
}) => {
  const user = await createUser("scheduled");
  await prisma.user.update({
    where: { id: user.id },
    data: { deletedAt: new Date() },
  });
  await loginWithEmail(page, { email: user.email });
  await page.goto("/settings/profile");
  await page.getByRole("button", { name: "Cancel deletion" }).click();
  await expect(
    page.getByRole("button", { name: "Delete account" }),
  ).toBeVisible();
  const { deletedAt } = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
  });
  expect(deletedAt).toBeNull();
});
