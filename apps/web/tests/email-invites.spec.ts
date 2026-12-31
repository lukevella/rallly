// apps/web/tests/email-invites.spec.ts
import { readFile } from "node:fs/promises";
import type { Browser, Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { captureOne, deleteAllMessages } from "@rallly/test-helpers";
import { FREE_EMAIL_INVITES_SINCE } from "@/features/poll/invite/constants";
import { InvitePage } from "./invite-page";
import { NewPollPage } from "./new-poll-page";
import {
  createSpaceInDb,
  createUserInDb,
  loginWithEmail,
  upgradeSpaceToPro,
} from "./test-utils";

/**
 * The invite dialog collects addresses, typed, pasted or from a CSV file, and
 * sends them in one go. The invitees sheet lists every invite with its status.
 * Free hosts send from a one time allowance, then see the
 * way to upgrade. The emailed link keeps granting the invitee edit access to
 * their response.
 */

const PRO_HOST = "email-invites-pro@rallly.co";
const FREE_HOST = "email-invites-free@rallly.co";
const MULTI_SPACE_HOST = "email-invites-multi-space@rallly.co";
const CLEAN_URL_HOST = "email-invites-clean-url@rallly.co";
const CSV_HOST = "email-invites-csv@rallly.co";
const SUGGESTIONS_HOST = "email-invites-suggestions@rallly.co";
const SUGGESTIONS_MEMBER = "email-invites-suggestions-member@rallly.co";
const GROUPS_HOST = "email-invites-groups@rallly.co";
const GROUPS_MEMBER = "email-invites-groups-member@rallly.co";
const INVITEE = "email-invitee@rallly.co";
const SECOND_INVITEE = "email-invitee-2@rallly.co";
const POLL_TITLE = "Email Invites Poll";

test.describe.configure({ mode: "serial" });

async function cleanup() {
  await prisma.user.deleteMany({
    where: {
      email: {
        in: [
          PRO_HOST,
          FREE_HOST,
          MULTI_SPACE_HOST,
          CLEAN_URL_HOST,
          CSV_HOST,
          SUGGESTIONS_HOST,
          SUGGESTIONS_MEMBER,
          GROUPS_HOST,
          GROUPS_MEMBER,
        ],
      },
    },
  });
}

async function openAsGuest(browser: Browser, inviteUrl: string) {
  const context = await browser.newContext();
  const guestPage = await context.newPage();
  await guestPage.goto(inviteUrl.replace(/&amp;/g, "&"));
  return { guestPage, close: () => context.close() };
}

// The invite list is server data, so a guest's activity only shows after
// the host's page reloads.
/**
 * A fresh context has no guest cookie, so the only thing identifying the
 * viewer is the token in the link.
 */
async function renameThroughInviteLink(
  browser: Browser,
  inviteUrl: string,
  { from, to }: { from: string; to: string },
) {
  const guest = await openAsGuest(browser, inviteUrl);
  try {
    const { guestPage } = guest;
    const status = guestPage.getByRole("region", { name: "Status" });
    await expect(status).toContainText(from);
    await status.getByRole("button", { name: "Change name" }).click();
    const dialog = guestPage.getByRole("dialog", { name: "Change name" });
    await dialog.getByLabel("Name").fill(to);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(status).toContainText(to);
  } finally {
    await guest.close();
  }
}

/** Through the participant's menu in the poll page's participants list. */
async function deleteResponse(page: Page, name: string) {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("alertdialog", { name: `Delete ${name}?` });
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden();
  // The list update is optimistic, so wait for the row to actually be gone
  // before reading the invite it released.
  await expect
    .poll(async () =>
      prisma.participant.count({
        where: { name, poll: { title: POLL_TITLE } },
      }),
    )
    .toBe(0);
}

async function openInviteDialog(page: Page) {
  // The quick action and the Invitees section both open it.
  await page.getByRole("button", { name: "Invite by email" }).first().click();
  return page.getByRole("dialog", { name: "Invite by email" });
}

async function reopenInviteDialog(page: Page) {
  await page.reload();
  return openInviteDialog(page);
}

async function openInviteesSheet(page: Page) {
  await page.getByRole("button", { name: "View all invitees" }).click();
  return page.getByRole("dialog", { name: "Invitees" });
}

async function reopenInviteesSheet(page: Page) {
  await page.reload();
  return openInviteesSheet(page);
}

async function addAddress(dialog: Locator, address: string) {
  const field = dialog.getByLabel("Email addresses");
  await field.fill(address);
  await field.press("Enter");
}

async function sendInvite(dialog: Locator, address: string) {
  await addAddress(dialog, address);
  await dialog.getByRole("button", { name: "Send 1 invite" }).click();
}

test.describe("Email invites", () => {
  test.beforeAll(async () => {
    await cleanup();
    await deleteAllMessages();
  });

  test.afterAll(async () => {
    await cleanup();
  });

  test("pro host sends, sees status, and is stopped on duplicates", async ({
    page,
  }) => {
    const user = await createUserInDb({ email: PRO_HOST, name: "Pro Host" });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    await upgradeSpaceToPro({ spaceId: space.id, userId: user.id, seats: 1 });

    await loginWithEmail(page, { email: PRO_HOST });
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    const pollPage = await newPollPage.create({ name: POLL_TITLE });
    await deleteAllMessages();

    const dialog = await pollPage.openShareDialog();
    await sendInvite(dialog, INVITEE);
    await expect(page.getByText("1 invite sent")).toBeVisible();
    await expect(dialog).toBeHidden();

    const row = (await openInviteesSheet(page))
      .getByRole("listitem")
      .filter({ hasText: INVITEE });
    await expect(row.getByText("Sent")).toBeVisible();

    const { email } = await captureOne(INVITEE);
    expect(email.Subject).toBe(
      `Pro Host invited you to respond to ${POLL_TITLE}`,
    );
    expect(email.HTML).toContain("/invite/");
    expect(email.HTML).toContain("?token=");
    // Replies reach the host, not the From address.
    expect(email.ReplyTo.map((address) => address.Address)).toEqual([PRO_HOST]);

    // The row menu copies the same personal link the email carried, so a
    // host reaching the invitee another way keeps the response attributed.
    const emailedUrl = email.HTML.match(
      /href="([^"]*\/invite\/[^"]*token=[^"]*)"/,
    )?.[1];
    await row.getByRole("button", { name: `Options for ${INVITEE}` }).click();
    await page.getByRole("menuitem", { name: "Copy personal link" }).click();
    await expect(
      page.getByText(`Personal link for ${INVITEE} copied`),
    ).toBeVisible();
    expect(await page.evaluate("navigator.clipboard.readText()")).toBe(
      emailedUrl,
    );

    // Same address again is pointed out and can't be sent.
    await page.keyboard.press("Escape");
    const duplicate = await openInviteDialog(page);
    await addAddress(duplicate, INVITEE);
    await expect(
      duplicate
        .getByRole("listitem")
        .filter({ hasText: INVITEE })
        .getByText("Already invited"),
    ).toBeVisible();
    await expect(
      duplicate.getByRole("button", { name: "Send invites" }),
    ).toBeDisabled();

    // Opening the emailed link records the open once, on the reader's first
    // interaction: a second visit neither moves the timestamp nor adds
    // another activity event.
    expect(emailedUrl).toBeTruthy();
    const browser = page.context().browser();
    expect(browser).toBeTruthy();
    const guest = await openAsGuest(browser as Browser, emailedUrl as string);
    const invite = await prisma.pollInvite.findFirstOrThrow({
      where: { email: INVITEE, poll: { title: POLL_TITLE } },
      select: { id: true },
    });
    // Retried: a keypress before hydration has no listener to reach.
    await expect(async () => {
      await guest.guestPage.keyboard.press("Tab");
      const row = await prisma.pollInvite.findUniqueOrThrow({
        where: { id: invite.id },
        select: { openedAt: true },
      });
      expect(row.openedAt).not.toBeNull();
    }).toPass();
    const { openedAt } = await prisma.pollInvite.findUniqueOrThrow({
      where: { id: invite.id },
      select: { openedAt: true },
    });

    await guest.guestPage.reload();
    await expect(
      guest.guestPage.getByRole("heading", { name: POLL_TITLE }),
    ).toBeVisible();
    // Wait for the second visit's open action to finish, so the checks below
    // see what a repeat open did rather than a press that never landed.
    const inviteToken = new URL(
      (emailedUrl as string).replace(/&amp;/g, "&"),
    ).searchParams.get("token") as string;
    // One waiter across the retries: the recorder stops listening after the
    // first press it receives, so a later press sends nothing to wait for.
    let landed = false;
    const repeatOpen = guest.guestPage
      .waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.request().headers()["next-action"] !== undefined &&
          (response.request().postData() ?? "").includes(inviteToken),
        { timeout: 15_000 },
      )
      .then(() => {
        landed = true;
      });
    await expect(async () => {
      if (!landed) {
        await guest.guestPage.keyboard.press("Tab");
      }
      expect(landed).toBe(true);
    }).toPass({ timeout: 15_000 });
    await repeatOpen;

    const openedRow = (await reopenInviteesSheet(page))
      .getByRole("listitem")
      .filter({ hasText: INVITEE });
    await expect(openedRow.getByText("Opened")).toBeVisible();
    const reread = await prisma.pollInvite.findUniqueOrThrow({
      where: { id: invite.id },
      select: { openedAt: true },
    });
    expect(reread.openedAt).toEqual(openedAt);
    expect(
      await prisma.pollActivity.count({
        where: { inviteId: invite.id, type: "invite_opened" },
      }),
    ).toBe(1);

    // Contacts are only ever added on purpose. Checked this late so anything
    // saved after the invite's response would have landed.
    expect(await prisma.contact.count({ where: { spaceId: space.id } })).toBe(
      0,
    );

    // Responding through the emailed link joins the response to the invite,
    // and the response takes the invite's token as its own.
    await new InvitePage(guest.guestPage).addParticipant("Invited Guest");
    await guest.close();
    const converted = await prisma.pollInvite.findUniqueOrThrow({
      where: { id: invite.id },
      select: { token: true, participant: { select: { token: true } } },
    });
    expect(converted.participant?.token).toBe(converted.token);

    const respondedRow = (await reopenInviteesSheet(page))
      .getByRole("listitem")
      .filter({ hasText: INVITEE });
    await expect(respondedRow.getByText("Responded")).toBeVisible();
    await page.keyboard.press("Escape");

    // Opening the same link again, with no cookie, edits that response.
    await renameThroughInviteLink(browser as Browser, emailedUrl as string, {
      from: "Invited Guest",
      to: "Renamed Guest",
    });
    await page.reload();
    await expect(
      page.locator("#main-content").getByText("Renamed Guest"),
    ).toBeVisible();

    // Deleting the response reverts the invite to pending: the row goes back
    // to Opened, and the link keeps working because the response released
    // the token it had taken from the invite.
    await deleteResponse(page, "Renamed Guest");
    const revertedRow = (await reopenInviteesSheet(page))
      .getByRole("listitem")
      .filter({ hasText: INVITEE });
    await expect(revertedRow.getByText("Opened")).toBeVisible();
    await page.keyboard.press("Escape");

    const reverted = await prisma.pollInvite.findUniqueOrThrow({
      where: { id: invite.id },
      select: { participantId: true, token: true, revokedAt: true },
    });
    expect(reverted.participantId).toBeNull();
    expect(reverted.revokedAt).toBeNull();
    expect(reverted.token).toBe(converted.token);

    // Responding through the same link a second time converts it again and
    // takes the token back.
    const second = await openAsGuest(browser as Browser, emailedUrl as string);
    await new InvitePage(second.guestPage).addParticipant("Second Response");
    await second.close();

    const reconverted = await prisma.pollInvite.findUniqueOrThrow({
      where: { id: invite.id },
      select: { token: true, participant: { select: { token: true } } },
    });
    expect(reconverted.participant?.token).toBe(reconverted.token);

    const respondedAgainRow = (await reopenInviteesSheet(page))
      .getByRole("listitem")
      .filter({ hasText: INVITEE });
    await expect(respondedAgainRow.getByText("Responded")).toBeVisible();
  });

  test("creation opens the dialog and leaves the URL clean", async ({
    page,
  }) => {
    const user = await createUserInDb({
      email: CLEAN_URL_HOST,
      name: "Clean URL Host",
    });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    await upgradeSpaceToPro({ spaceId: space.id, userId: user.id, seats: 1 });

    await loginWithEmail(page, { email: CLEAN_URL_HOST });
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    const pollPage = await newPollPage.create({
      name: `${POLL_TITLE} Clean URL`,
    });

    const dialog = await pollPage.openShareDialog();
    await expect(page).toHaveURL(/\/polls\/[^/?]+$/);

    // Sending an invite refreshes the route; a router sync must not put the
    // consumed param back on the address bar.
    await sendInvite(dialog, INVITEE);
    await expect(dialog).toBeHidden();
    const sheet = await openInviteesSheet(page);
    const row = sheet.getByRole("listitem").filter({ hasText: INVITEE });
    await expect(row.getByText("Sent")).toBeVisible();
    await expect(page).toHaveURL(/\/polls\/[^/?]+$/);

    // Removing a pending invite drops the row and stops its token; sending
    // to the same address again reactivates it.
    await row.getByRole("button", { name: `Options for ${INVITEE}` }).click();
    await page.getByRole("menuitem", { name: "Remove invite" }).click();
    await expect(page.getByText(`Invite for ${INVITEE} removed`)).toBeVisible();
    await expect(row).toBeHidden();
    await expect(sheet.getByText("No one invited yet")).toBeVisible();
    const revoked = await prisma.pollInvite.findFirstOrThrow({
      where: { email: INVITEE, poll: { title: `${POLL_TITLE} Clean URL` } },
      select: { id: true, revokedAt: true },
    });
    expect(revoked.revokedAt).not.toBeNull();
    expect(
      await prisma.pollActivity.count({
        where: { inviteId: revoked.id, type: "invite_revoked" },
      }),
    ).toBe(1);

    await page.keyboard.press("Escape");
    await sendInvite(await openInviteDialog(page), INVITEE);
    await expect(dialog).toBeHidden();
    await openInviteesSheet(page);
    await expect(row.getByText("Sent")).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole("button", { name: "Invite by email" }).first(),
    ).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  test("imports a CSV file and sends to everyone left in the list", async ({
    page,
  }) => {
    const user = await createUserInDb({ email: CSV_HOST, name: "CSV Host" });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    await upgradeSpaceToPro({ spaceId: space.id, userId: user.id, seats: 1 });
    await loginWithEmail(page, { email: CSV_HOST });
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    await newPollPage.create({ name: `${POLL_TITLE} CSV` });
    const dialog = await openInviteDialog(page);

    // The template is a file the import accepts.
    const download = page.waitForEvent("download");
    await dialog.getByRole("link", { name: "Download CSV template" }).click();
    const template = await (await download).path();
    const fileInput = dialog.getByTestId("invite-csv-input");
    await fileInput.setInputFiles({
      name: "template.csv",
      mimeType: "text/csv",
      buffer: await readFile(template),
    });
    await expect(dialog.getByText("Jessie Smith")).toBeVisible();
    await dialog
      .getByRole("button", { name: "Remove jessie.smith@example.com" })
      .click();
    await expect(dialog.getByRole("listitem")).toHaveCount(0);

    await fileInput.setInputFiles({
      name: "guests.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "name;email\nAlex Kim;csv-alex@rallly.co\n;csv-sam@rallly.co\nBroken;csv-broken@",
      ),
    });
    await expect(
      dialog.getByRole("listitem").filter({ hasText: "Broken" }),
    ).toContainText("Invalid email");

    // Typed addresses join the imported ones; a repeat doesn't add a row.
    await addAddress(dialog, "csv-sam@rallly.co, csv-typed@rallly.co");
    await expect(dialog.getByRole("listitem")).toHaveCount(4);

    // A pasted column keeps its lines apart, with what's wrong left to fix.
    const field = dialog.getByLabel("Email addresses");
    const pasteAtStart = (text: string) =>
      field.evaluate((input: HTMLInputElement, text) => {
        input.setSelectionRange(0, 0);
        const clipboardData = new DataTransfer();
        clipboardData.setData("text", text);
        input.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
      }, text);
    await pasteAtStart("csv-typed@rallly.co\nbroken@");
    await expect(field).toHaveValue("broken@");
    await expect(dialog.getByRole("listitem")).toHaveCount(4);
    // A line break at the end still separates it from what was there.
    await pasteAtStart("csv-pasted@rallly.co\n");
    await expect(dialog.getByRole("listitem")).toHaveCount(5);
    await expect(field).toHaveValue("broken@");
    await dialog
      .getByRole("button", { name: "Remove csv-pasted@rallly.co" })
      .click();
    await field.fill("");

    await dialog.getByRole("button", { name: "Send 3 invites" }).click();
    await expect(page.getByText("3 invites sent")).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(
      await prisma.pollInvite.findMany({
        where: { poll: { title: `${POLL_TITLE} CSV` } },
        select: { email: true, name: true },
        orderBy: { email: "asc" },
      }),
    ).toEqual([
      { email: "csv-alex@rallly.co", name: "Alex Kim" },
      { email: "csv-sam@rallly.co", name: null },
      { email: "csv-typed@rallly.co", name: null },
    ]);
  });

  test("suggests people from the host's other polls", async ({ page }) => {
    const user = await createUserInDb({
      email: SUGGESTIONS_HOST,
      name: "Suggestions Host",
    });
    const member = await createUserInDb({
      email: SUGGESTIONS_MEMBER,
      name: "Suggestions Member",
    });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    const otherSpace = await createSpaceInDb({
      name: "Other",
      ownerId: user.id,
      tier: "pro",
    });
    await upgradeSpaceToPro({ spaceId: space.id, userId: user.id, seats: 2 });
    await prisma.space.update({
      where: { id: space.id },
      data: { shared: false },
    });

    const createPastPoll = ({
      key,
      userId = user.id,
      spaceId = space.id,
      deleted = false,
      invites = [],
      participants = [],
    }: {
      key: string;
      userId?: string;
      spaceId?: string;
      deleted?: boolean;
      invites?: { email: string; name?: string; revokedAt?: Date }[];
      participants?: { email?: string; name: string; userId?: string }[];
    }) =>
      prisma.poll.create({
        data: {
          id: `suggestions-${key}`,
          title: `${POLL_TITLE} ${key}`,
          userId,
          spaceId,
          deleted,
          deletedAt: deleted ? new Date() : null,
          invites: {
            create: invites.map((invite, index) => ({
              ...invite,
              token: `suggestions-${key}-${index}`,
            })),
          },
          participants: {
            create: participants.map((participant, index) => ({
              ...participant,
              token: `suggestions-${key}-response-${index}`,
            })),
          },
        },
      });
    await createPastPoll({
      key: "past",
      invites: [
        { email: "past-jessie@rallly.co", name: "Jessie Smith" },
        { email: "past-alex@rallly.co", name: "Alex Kim" },
        { email: "past-nameless@rallly.co" },
        { email: "past-removed@rallly.co", revokedAt: new Date() },
      ],
      participants: [
        { email: "Past-Robin@rallly.co", name: "Robin Lee" },
        // Invited too, so listed once, under the name the host gave.
        { email: "Past-Jessie@rallly.co", name: "jess" },
        { name: "No Email" },
        { email: SUGGESTIONS_HOST, name: "Host as a guest" },
        {
          email: "past-host-alias@rallly.co",
          name: "Host",
          userId: user.id,
        },
      ],
    });
    await createPastPoll({
      key: "deleted",
      deleted: true,
      invites: [{ email: "past-deleted@rallly.co" }],
      participants: [
        { email: "past-deleted-response@rallly.co", name: "Deleted" },
      ],
    });
    await createPastPoll({
      key: "member",
      userId: member.id,
      invites: [{ email: "past-member@rallly.co" }],
      participants: [
        { email: "past-member-response@rallly.co", name: "Member's" },
      ],
    });
    await createPastPoll({
      key: "other-space",
      spaceId: otherSpace.id,
      invites: [{ email: "past-other-space@rallly.co" }],
      participants: [
        { email: "past-other-space-response@rallly.co", name: "Other space" },
      ],
    });

    await loginWithEmail(page, { email: SUGGESTIONS_HOST });
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    await newPollPage.create({ name: `${POLL_TITLE} Suggestions` });
    const dialog = await openInviteDialog(page);
    const field = dialog.getByLabel("Email addresses");
    const options = page.getByRole("option");

    // Not from deleted polls, other spaces or, as this space isn't shared,
    // other members. Nor anyone whose invite was removed, nor the host.
    await field.click();
    await expect(options).toHaveCount(4);

    // Picking several keeps the suggestions open, without those picked.
    const smithSearch = page.waitForResponse(/suggestions.*smith/);
    await field.pressSequentially("smith");
    await smithSearch;
    await expect(options).toHaveCount(1);
    // The next search starts from everyone, not from the last one's results.
    let releaseSearch = () => {};
    const released = new Promise<void>((resolve) => {
      releaseSearch = resolve;
    });
    await page.route(/suggestions.*past-al/, async (route) => {
      await released;
      await route.continue();
    });
    await options.filter({ hasText: "Jessie Smith" }).click();
    await expect(field).toHaveValue("");
    await expect(options).toHaveCount(3);
    await field.pressSequentially("past-al");
    await expect(options).toHaveCount(1);
    releaseSearch();
    await field.press("ArrowDown");
    await field.press("Enter");
    await expect(field).toHaveValue("");
    await expect(options).toHaveCount(2);

    // Someone who responded without ever being invited.
    await field.pressSequentially("robin");
    await expect(options).toHaveCount(1);
    await options.filter({ hasText: "Robin Lee" }).click();
    await expect(field).toHaveValue("");
    await expect(options).toHaveCount(1);

    // Enter without choosing a suggestion adds what was typed.
    await field.pressSequentially("past-nameless@rallly.com");
    await field.press("Enter");
    await expect(dialog.getByRole("listitem")).toHaveCount(4);

    // Escape closes the suggestions, not the dialog.
    await field.click();
    await expect(options).toHaveCount(1);
    await field.press("Escape");
    await expect(options).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("button", { name: "Remove past-nameless@rallly.com" })
      .click();

    await dialog.getByRole("button", { name: "Send 3 invites" }).click();
    await expect(dialog).toBeHidden();
    expect(
      await prisma.pollInvite.findMany({
        where: { poll: { title: `${POLL_TITLE} Suggestions` } },
        select: { email: true, name: true },
        orderBy: { email: "asc" },
      }),
    ).toEqual([
      { email: "past-alex@rallly.co", name: "Alex Kim" },
      { email: "past-jessie@rallly.co", name: "Jessie Smith" },
      { email: "past-robin@rallly.co", name: "Robin Lee" },
    ]);

    // People already invited are only found by searching, and can't be picked.
    await openInviteDialog(page);
    await field.click();
    await expect(options).toHaveCount(1);
    await field.pressSequentially("jessie");
    await expect(options).toHaveCount(1);
    await expect(options).toContainText("Already invited");
    await expect(options).toBeDisabled();

    // The same goes for someone who responded through the shared link.
    await prisma.participant.create({
      data: {
        name: "Nameless",
        email: "Past-Nameless@rallly.co",
        token: "suggestions-current-response",
        poll: {
          connect: {
            id: (
              await prisma.poll.findFirstOrThrow({
                where: { title: `${POLL_TITLE} Suggestions` },
              })
            ).id,
          },
        },
      },
    });
    await reopenInviteDialog(page);
    await field.click();
    await field.pressSequentially("past-nameless");
    await expect(options).toHaveCount(1);
    await expect(options).toContainText("Already responded");
    await expect(options).toBeDisabled();

    // Once members share their polls, they share the people in them.
    await prisma.space.update({
      where: { id: space.id },
      data: { shared: true },
    });
    await reopenInviteDialog(page);
    await field.click();
    await expect(options).toHaveCount(2);
    await expect(
      options.filter({ hasText: "past-member@rallly.co" }),
    ).toBeVisible();
    await expect(
      options.filter({ hasText: "past-member-response@rallly.co" }),
    ).toBeVisible();
  });

  test("invites contacts, and everyone in a contact group", async ({
    page,
  }) => {
    const user = await createUserInDb({
      email: GROUPS_HOST,
      name: "Groups Host",
    });
    const member = await createUserInDb({
      email: GROUPS_MEMBER,
      name: "Groups Member",
    });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    await upgradeSpaceToPro({ spaceId: space.id, userId: user.id, seats: 2 });
    const createGroup = async (
      name: string,
      people: { name: string; email: string }[],
    ) => {
      await prisma.contact.createMany({
        data: people.map((person) => ({
          ...person,
          spaceId: space.id,
          source: "manual",
        })),
        skipDuplicates: true,
      });
      const contacts = await prisma.contact.findMany({
        where: {
          spaceId: space.id,
          email: { in: people.map(({ email }) => email) },
        },
      });
      await prisma.contactGroup.create({
        data: {
          spaceId: space.id,
          name,
          members: { create: contacts.map(({ id }) => ({ contactId: id })) },
        },
      });
    };
    const alex = { name: "Alex Kim", email: "group-alex@rallly.co" };
    const jessie = { name: "Jessie Smith", email: "group-jessie@rallly.co" };
    const robin = { name: "Robin Lee", email: "group-robin@rallly.co" };
    const taylor = { name: "Taylor Reed", email: "group-taylor@rallly.co" };
    const crowd = Array.from({ length: 101 }, (_, i) => ({
      name: `Crowd ${i}`,
      email: `group-crowd-${i}@rallly.co`,
    }));
    await createGroup("Committee", [alex, jessie, robin]);
    await createGroup("Crowd", crowd);
    await createGroup("Empty", []);
    await createGroup("Solo group", [taylor]);
    await prisma.contact.create({
      data: {
        spaceId: space.id,
        name: "Sam Solo",
        email: "group-sam@rallly.co",
        source: "manual",
      },
    });
    // In another poll under another name, so a contact who is listed once.
    await prisma.poll.create({
      data: {
        id: "groups-past",
        title: `${POLL_TITLE} groups past`,
        userId: user.id,
        spaceId: space.id,
        invites: {
          create: {
            email: jessie.email,
            name: "jess",
            token: "groups-past-invite",
          },
        },
      },
    });

    await loginWithEmail(page, { email: GROUPS_HOST });
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    await newPollPage.create({ name: `${POLL_TITLE} Groups` });
    const dialog = await openInviteDialog(page);
    const field = dialog.getByLabel("Email addresses");
    const options = page.getByRole("option");
    const rows = dialog.getByRole("listitem");

    // Groups with someone in them, then the person from the other poll.
    await field.click();
    await expect(options).toHaveText([
      /Committee.*3 people/,
      /Crowd.*101 people/,
      /Solo group.*1 person/,
      /Jessie Smith/,
    ]);
    await field.pressSequentially("jess");
    await expect(options).toHaveCount(1);
    await expect(options).toContainText("Jessie Smith");

    // Contacts are found by searching.
    await field.fill("solo");
    await options.filter({ hasText: "Sam Solo" }).click();
    await expect(rows).toHaveCount(1);

    // More than one send can carry adds no one.
    await field.fill("crowd");
    await options.filter({ hasText: "101 people" }).click();
    await expect(
      dialog.getByText("You can invite up to 100 people at a time"),
    ).toBeVisible();
    await expect(rows).toHaveCount(1);

    // Nothing can be sent until every group picked has loaded.
    const releases: (() => void)[] = [];
    await page.route(/polls\.invites\.groupInvitees/, async (route) => {
      await new Promise<void>((resolve) => releases.push(resolve));
      await route.continue();
    });
    const send = dialog.getByRole("button", { name: /^Send \d+ invites?$/ });
    await field.fill("solo group");
    await options.filter({ hasText: "Solo group" }).click();
    await expect.poll(() => releases.length).toBe(1);
    await field.fill("COMMIT");
    await options.filter({ hasText: "Committee" }).click();
    await expect.poll(() => releases.length).toBe(2);
    releases[0]?.();
    await expect(rows).toHaveCount(2);
    await expect(send).toBeDisabled();
    await expect(send).toHaveAccessibleDescription(
      "Adding people from the group…",
    );
    releases[1]?.();
    await expect(rows).toHaveCount(5);
    await expect(send).toBeEnabled();
    await page.unroute(/polls\.invites\.groupInvitees/);
    await dialog
      .getByRole("button", { name: `Remove ${taylor.email}` })
      .click();
    await expect(field).toHaveValue("");
    await expect(options).toHaveCount(0);
    await expect(rows).toHaveCount(4);
    await dialog.getByRole("button", { name: `Remove ${robin.email}` }).click();

    // Typing an address still works, and doesn't save a contact.
    await addAddress(dialog, "group-typed@rallly.co");
    await dialog.getByRole("button", { name: "Send 4 invites" }).click();
    await expect(dialog).toBeHidden();
    expect(
      await prisma.pollInvite.findMany({
        where: { poll: { title: `${POLL_TITLE} Groups` } },
        select: { email: true, name: true },
        orderBy: { email: "asc" },
      }),
    ).toEqual([
      alex,
      jessie,
      { email: "group-sam@rallly.co", name: "Sam Solo" },
      { email: "group-typed@rallly.co", name: null },
    ]);
    expect(
      await prisma.contact.count({
        where: { spaceId: space.id, email: "group-typed@rallly.co" },
      }),
    ).toBe(0);

    // Those already invited are shown but not invited again.
    await reopenInviteDialog(page);
    await field.click();
    await options.filter({ hasText: "Committee" }).click();
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: "Already invited" })).toHaveCount(2);
    await expect(
      dialog.getByRole("button", { name: "Send 1 invite" }),
    ).toBeEnabled();

    // Where members work independently, only the host's own are offered.
    await prisma.spaceMember.create({
      data: { spaceId: space.id, userId: member.id, role: "MEMBER" },
    });
    await prisma.space.update({
      where: { id: space.id },
      data: { shared: false },
    });
    await prisma.contactGroup.create({
      data: {
        spaceId: space.id,
        name: "Member committee",
        createdById: member.id,
        members: {
          create: {
            contact: {
              create: {
                spaceId: space.id,
                name: "Committee Chair",
                email: "group-chair@rallly.co",
                source: "manual",
                createdById: member.id,
              },
            },
          },
        },
      },
    });
    await reopenInviteDialog(page);
    const search = page.waitForResponse(
      (response) =>
        response.url().includes("polls.invites.suggestions") &&
        decodeURIComponent(response.url()).includes("committee"),
    );
    await field.fill("committee");
    await search;
    await expect(options).toHaveText([/^Committee.*3 people/]);
  });

  test("free host sends from the free allowance until it runs out", async ({
    page,
  }) => {
    const user = await createUserInDb({ email: FREE_HOST, name: "Free Host" });
    const space = await prisma.space.findFirstOrThrow({
      where: { ownerId: user.id },
    });
    await loginWithEmail(page, { email: FREE_HOST });
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    await newPollPage.create({ name: `${POLL_TITLE} Free` });

    const tile = page.getByRole("button", { name: /^Invite by email/ }).first();
    await expect(
      tile.getByRole("img", { name: "Unlock with Rallly Pro" }),
    ).not.toBeAttached();
    await tile.click();
    const dialog = page.getByRole("dialog", { name: "Invite by email" });
    await expect(dialog.getByText("10 invites left")).toBeVisible();

    await sendInvite(dialog, INVITEE);
    await expect(dialog).toBeHidden();
    await openInviteDialog(page);
    await expect(dialog.getByText("9 invites left")).toBeVisible();

    // Spend the rest of the allowance without sending eight emails.
    const period = new Date(
      Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
    );
    await prisma.spaceUsage.update({
      where: {
        spaceId_resource_period: {
          spaceId: space.id,
          resource: "email_invite",
          period,
        },
      },
      data: { count: 9 },
    });

    // More people than invites left is stopped before anything is sent.
    await reopenInviteDialog(page);
    await expect(
      dialog.getByText("1 invite left", { exact: true }),
    ).toBeVisible();
    await addAddress(dialog, `${SECOND_INVITEE}, email-invitee-3@rallly.co`);
    await expect(
      dialog.getByText("You have 1 free invite left."),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Send 2 invites" }),
    ).toBeDisabled();
    await dialog
      .getByRole("button", { name: "Remove email-invitee-3@rallly.co" })
      .click();

    // Someone who answered through the shared link spends nothing.
    const { id: pollId } = await prisma.poll.findFirstOrThrow({
      where: { title: `${POLL_TITLE} Free` },
    });
    await prisma.participant.create({
      data: {
        pollId,
        name: "Link Guest",
        email: "Link-Guest@rallly.co",
        token: "email-invites-link-guest",
      },
    });
    await reopenInviteDialog(page);
    await addAddress(dialog, `${SECOND_INVITEE}, link-guest@rallly.co`);
    await expect(
      dialog.getByRole("listitem").filter({ hasText: "link-guest@rallly.co" }),
    ).toContainText("Already responded");

    // The last free invite goes out, then the form gives way.
    await dialog.getByRole("button", { name: "Send 1 invite" }).click();
    await expect(dialog).toBeHidden();
    await openInviteDialog(page);
    const limit = dialog.getByTestId("invite-limit-reached");
    await expect(limit).toBeVisible();
    await expect(limit.getByText("No free invites left")).toBeVisible();
    await expect(dialog.getByText("0 invites left")).toBeVisible();
    await expect(dialog.getByLabel("Email addresses")).toBeHidden();
    await expect
      .poll(() =>
        prisma.pollInvite.count({
          where: { poll: { title: `${POLL_TITLE} Free` } },
        }),
      )
      .toBe(2);

    // Still spent after a reload, and the way out is the pay wall.
    const spent = await reopenInviteDialog(page);
    const spentLimit = spent.getByTestId("invite-limit-reached");
    await expect(spentLimit).toBeVisible();
    await spentLimit.getByRole("button", { name: "Upgrade to Pro" }).click();
    await expect(page.getByText("Select plan:")).toBeVisible();
    await expect(
      page.getByText("Unlimited email invites", { exact: true }),
    ).toBeVisible();
  });

  test("an owner's free spaces share one allowance that does not reset", async ({
    page,
  }) => {
    const user = await createUserInDb({
      email: MULTI_SPACE_HOST,
      name: "Multi Space Host",
    });
    const usageIn = (monthsFromStart: number) => ({
      resource: "email_invite" as const,
      period: new Date(
        Date.UTC(
          FREE_EMAIL_INVITES_SINCE.getUTCFullYear(),
          FREE_EMAIL_INVITES_SINCE.getUTCMonth() + monthsFromStart,
          1,
        ),
      ),
    });
    const otherFree = await createSpaceInDb({
      name: "Other Free",
      ownerId: user.id,
      tier: "hobby",
    });
    // A Pro space is unlimited, so what it sends is never charged to the rest.
    const pro = await createSpaceInDb({
      name: "Pro",
      ownerId: user.id,
      tier: "pro",
    });
    await prisma.spaceUsage.createMany({
      data: [
        // Months add up, from the one the allowance starts in.
        { spaceId: otherFree.id, ...usageIn(-1), count: 20 },
        { spaceId: otherFree.id, ...usageIn(0), count: 5 },
        { spaceId: otherFree.id, ...usageIn(1), count: 4 },
        { spaceId: pro.id, ...usageIn(0), count: 50 },
      ],
    });

    await loginWithEmail(page, { email: MULTI_SPACE_HOST });
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    await newPollPage.create({ name: `${POLL_TITLE} Multi Space` });

    const dialog = await reopenInviteDialog(page);
    await expect(dialog.getByText("1 invite left")).toBeVisible();

    // Spent elsewhere while this page is open, so only the server knows.
    await prisma.spaceUsage.updateMany({
      where: { spaceId: otherFree.id, ...usageIn(1) },
      data: { count: 5 },
    });
    await sendInvite(dialog, INVITEE);
    await expect(dialog.getByTestId("invite-limit-reached")).toBeVisible();
    await expect(dialog.getByText("0 invites left")).toBeVisible();
    expect(
      await prisma.pollInvite.count({
        where: { poll: { title: `${POLL_TITLE} Multi Space` } },
      }),
    ).toBe(0);
  });
});
