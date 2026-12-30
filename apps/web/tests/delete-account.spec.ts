import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { getCode } from "@rallly/test-helpers";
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

test("deletes the account immediately once the emailed code is entered", async ({
  page,
}) => {
  const user = await createUser("delete-now");
  const colleague = await createUser("colleague");
  const [sharedSpace, privateSpace] = await Promise.all(
    [true, false].map((shared) =>
      prisma.space.create({
        data: {
          name: "Colleague's",
          ownerId: colleague.id,
          tier: "pro",
          shared,
          members: {
            create: [
              { userId: colleague.id, role: "ADMIN" },
              { userId: user.id },
            ],
          },
          contacts: {
            create: {
              email: "zoe@example.com",
              name: "Zoe",
              source: "manual",
              createdById: user.id,
            },
          },
        },
      }),
    ),
  );
  await loginWithEmail(page, { email: user.email });
  await page.goto("/settings/profile");
  await page.getByRole("button", { name: "Delete account" }).click();

  const dialog = page.getByRole("dialog");
  const sendCode = dialog.getByRole("button", { name: "Send code" });
  const input = dialog.getByRole("textbox", { name: "Verification code" });
  const confirm = dialog.getByRole("button", { name: "Delete account" });

  await expect(
    dialog.getByText(/Contacts and groups you share .* will stay/),
  ).toBeVisible();
  await sendCode.click();
  const lockedCode = await getCode(user.email);
  const wrongCode = lockedCode === "000000" ? "111111" : "000000";

  for (const message of [
    "Your verification code is incorrect",
    "Your verification code is incorrect",
    "Too many incorrect attempts. Request a new code to continue.",
  ]) {
    await input.fill(wrongCode);
    await confirm.click();
    await expect(dialog.getByText(message)).toBeVisible();
    // The previous attempt's message is cleared before the next one, so an
    // equal message cannot be mistaken for the new result.
    await input.fill("");
    await expect(dialog.getByText(message)).toBeHidden();
  }

  // The right code no longer works once the attempts are used up.
  await input.fill(lockedCode);
  await confirm.click();
  await expect(
    dialog.getByText("This code has expired. Request a new one to continue."),
  ).toBeVisible();
  expect(await prisma.user.count({ where: { id: user.id } })).toBe(1);

  await dialog.getByRole("button", { name: "Back" }).click();
  await sendCode.click();
  await input.fill(await getCode(user.email));
  // A complete code does not submit by itself.
  await expect(confirm).toBeEnabled();
  expect(await prisma.user.count({ where: { id: user.id } })).toBe(1);

  await confirm.click();
  await expect
    .poll(() => prisma.user.count({ where: { id: user.id } }))
    .toBe(0);
  expect(await prisma.space.count({ where: { ownerId: user.id } })).toBe(0);
  // Contacts shared with others stay with them; private ones go.
  expect(
    await prisma.contact.findMany({
      where: { spaceId: { in: [sharedSpace.id, privateSpace.id] } },
      select: { spaceId: true, createdById: true },
    }),
  ).toEqual([{ spaceId: sharedSpace.id, createdById: null }]);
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
