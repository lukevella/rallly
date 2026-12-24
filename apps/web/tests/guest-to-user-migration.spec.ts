import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { deleteAllMessages } from "@rallly/test-helpers";
import { LoginPage } from "./login-page";
import { NewPollPage } from "./new-poll-page";
import { RegisterPage } from "./register-page";

const testUser = {
  name: "Test User",
  email: "testuser@example.com",
};

test.describe.serial(() => {
  test.beforeAll(async () => {
    await deleteAllMessages();
  });

  test.afterAll(async () => {
    // Clean up the test user
    await prisma.user.deleteMany({
      where: {
        email: testUser.email,
      },
    });
  });

  test("guest user can create a poll and convert to registered user", async ({
    page,
  }) => {
    // Step 1: Create a poll as guest
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    const { pollId } = await newPollPage.create({ name: "Monthly Meetup" });

    // Step 2: Go to the combined login and registration page
    await page.getByRole("link", { name: "Log in to manage" }).click();
    await expect(page).toHaveURL(/\/login\?/);

    // Step 3: Complete registration
    const registerPage = new RegisterPage(page);
    await registerPage.register(testUser);

    // Step 4: Setup returns them to the poll, now adopted into their space,
    // which sends it on to the poll page
    await expect(
      page.getByRole("heading", { name: "Monthly Meetup" }).first(),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/polls/${pollId}$`));
    const poll = await prisma.poll.findUnique({ where: { id: pollId } });
    expect(poll?.spaceId).toBeTruthy();

    // A link to the retired guest page still finds the poll
    await page.goto(`/poll/${pollId}`);
    await expect(page).toHaveURL(new RegExp(`/polls/${pollId}$`));
  });

  test("guest user can create a poll and link it to existing user", async ({
    page,
  }) => {
    // Step 1: Create a poll as guest
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    const { pollId } = await newPollPage.create({ name: "Board Meeting" });
    const guestPoll = await prisma.poll.findUnique({
      where: { id: pollId },
    });
    expect(guestPoll?.userId).toBeTruthy();

    // Step 2: Go to login
    await page.getByRole("link", { name: "Log in to manage" }).click();
    await expect(page).toHaveURL(/\/login\?/);

    // Step 3: Complete login
    const loginPage = new LoginPage(page);
    await loginPage.login({
      email: testUser.email,
    });

    // Step 4: Verify the poll has been linked to the logged-in user
    await expect(
      page.getByRole("heading", { name: "Board Meeting" }).first(),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/polls/${pollId}$`));
    const [poll, user] = await Promise.all([
      prisma.poll.findUnique({ where: { id: pollId } }),
      prisma.user.findUnique({ where: { email: testUser.email } }),
    ]);
    expect(poll?.userId).toBe(user?.id);
    // Opening the poll put it in the account's space
    expect(poll?.spaceId).toBeTruthy();

    // The guest is removed only once its content has moved
    const guest = await prisma.user.findUnique({
      where: { id: guestPoll?.userId ?? "" },
    });
    expect(guest).toBeNull();
  });
});
