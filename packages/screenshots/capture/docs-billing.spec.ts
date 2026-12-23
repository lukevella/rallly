import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { Subscription } from "@rallly/database";
import { prisma } from "@rallly/database";
import { deleteAllMessages, loginWithEmail } from "@rallly/test-helpers";
import { docsImagePath } from "./helpers";

test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 900 } });

const width = 1280;

// A dialog animates in, so its box is only final once two reads agree.
async function settledBox(locator: Locator) {
  await locator.waitFor();
  let previous = "";
  await expect
    .poll(
      async () => {
        const current = JSON.stringify(await locator.boundingBox());
        const settled = current === previous;
        previous = current;
        return settled;
      },
      { intervals: [100] },
    )
    .toBe(true);
  const box = await locator.boundingBox();
  if (!box) throw new Error("dialog not visible");
  return box;
}

// Chromium leaves out the backdrop's blur when it captures a clipped region,
// so the whole viewport is captured and cropped on a blank page.
async function captureDialog(page: Page, name: string) {
  const box = await settledBox(page.getByRole("dialog"));
  // The backdrop fades in separately from the dialog.
  await page
    .locator('[data-slot="dialog-backdrop"]')
    .evaluate((el) =>
      Promise.all(el.getAnimations().map((animation) => animation.finished)),
    );
  const viewport = (await page.screenshot()).toString("base64");
  const cropPage = await page.context().newPage();
  await cropPage.setContent(
    `<body style="margin:0"><img style="display:block;width:${width}px" src="data:image/png;base64,${viewport}"></body>`,
  );
  const margin = 40;
  const x = Math.max(0, box.x - margin);
  const y = Math.max(0, box.y - margin);
  await cropPage.screenshot({
    path: docsImagePath(name),
    clip: {
      x,
      y,
      width: Math.min(width - x, box.width + margin * 2),
      height: box.height + margin * 2,
    },
  });
  await cropPage.close();
}

// The card a heading sits in, padded so its border and shadow show.
async function captureCard(page: Page, heading: string, name: string) {
  const card = page
    .getByText(heading, { exact: true })
    .first()
    .locator("xpath=ancestor::*[contains(@class, 'rounded')][1]");
  await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await card.boundingBox();
  if (!box) throw new Error(`${heading} card not visible`);
  const margin = 16;
  await page.screenshot({
    path: docsImagePath(name),
    clip: {
      x: box.x - margin,
      y: box.y - margin,
      width: box.width + margin * 2,
      height: box.height + margin * 2,
    },
  });
}

// The seeded owner has a Hobby space (sm-1) and a Pro space (sm-2). The
// selected space is whichever membership was selected last; both are
// restored after the run so other captures start from the space they expect.
const hobbyMembershipId = "sm-1";
const proMembershipId = "sm-2";
const subscriptionId = "sub-1";
const paymentMethodId = "docs-payment-method";

let savedSelections: { id: string; lastSelectedAt: Date | null }[];
let savedCustomerId: string | null;
let savedSubscription: Pick<
  Subscription,
  "amount" | "interval" | "periodStart" | "periodEnd" | "cancelAtPeriodEnd"
>;

async function selectSpace(membershipId: string) {
  await prisma.spaceMember.update({
    where: { id: membershipId },
    data: { lastSelectedAt: new Date() },
  });
}

test.beforeAll(async () => {
  savedSelections = await prisma.spaceMember.findMany({
    where: { id: { in: [hobbyMembershipId, proMembershipId] } },
    select: { id: true, lastSelectedAt: true },
  });
  ({ customerId: savedCustomerId } = await prisma.user.findUniqueOrThrow({
    where: { id: "user-1" },
    select: { customerId: true },
  }));
  savedSubscription = await prisma.subscription.findUniqueOrThrow({
    where: { id: subscriptionId },
    select: {
      amount: true,
      interval: true,
      periodStart: true,
      periodEnd: true,
      cancelAtPeriodEnd: true,
    },
  });
  // The seeded subscription is on an old price with a renewal date that goes
  // stale. Billing is captured on the current yearly list price, because a
  // monthly plan also offers a switch to yearly that needs live Stripe prices.
  await prisma.user.update({
    where: { id: "user-1" },
    data: { customerId: "cus_docs_screenshots" },
  });
  await prisma.subscription.update({
    where: { id: subscriptionId },
    data: {
      amount: 7200,
      interval: "year",
      periodStart: new Date(Date.now() - 65 * 864e5),
      periodEnd: new Date(Date.now() + 300 * 864e5),
      cancelAtPeriodEnd: false,
    },
  });
  await prisma.paymentMethod.deleteMany({ where: { id: paymentMethodId } });
  await prisma.paymentMethod.create({
    data: {
      id: paymentMethodId,
      userId: "user-1",
      type: "card",
      data: {
        brand: "visa",
        last4: "4242",
        exp_month: 8,
        exp_year: new Date().getFullYear() + 3,
      },
    },
  });
});

test.afterAll(async () => {
  await prisma.paymentMethod.deleteMany({ where: { id: paymentMethodId } });
  await prisma.subscription.update({
    where: { id: subscriptionId },
    data: savedSubscription,
  });
  await prisma.user.update({
    where: { id: "user-1" },
    data: { customerId: savedCustomerId },
  });
  for (const { id, lastSelectedAt } of savedSelections) {
    await prisma.spaceMember.update({
      where: { id },
      data: { lastSelectedAt },
    });
  }
});

test("billing screenshots", async ({ page }) => {
  // The first visit compiles every route on the dev server.
  test.setTimeout(240_000);
  await deleteAllMessages();
  await loginWithEmail(page, { email: "dev@rallly.co" });

  // Hobby: the Upgrade button and the pay wall it opens.
  await selectSpace(hobbyMembershipId);
  await page.goto("/settings/billing");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Upgrade" }).waitFor();
  await page.screenshot({
    path: docsImagePath("billing/hobby-plan"),
    clip: { x: 0, y: 0, width, height: 420 },
  });
  await page.getByRole("button", { name: "Upgrade" }).click();
  await page.getByRole("button", { name: "Continue to checkout" }).waitFor();
  await captureDialog(page, "billing/upgrade-dialog");
  await page.keyboard.press("Escape");

  // Pro: the plan, seats, payment method and cancellation.
  await selectSpace(proMembershipId);
  await page.goto("/settings/billing");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Manage seats" }).waitFor();
  await page.screenshot({
    path: docsImagePath("billing/billing-page"),
    clip: { x: 0, y: 0, width, height: 600 },
  });
  await captureCard(page, "Payment and billing", "billing/payment-and-billing");

  await page.getByRole("button", { name: "Manage seats" }).click();
  await captureDialog(page, "billing/manage-seats");
  // A fresh page rather than closing the dialog, so its exit animation
  // can't leave a second dialog or backdrop for the next capture.
  await page.reload();
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Cancel plan" }).click();
  await page.getByText("I only needed it for one event").click();
  await captureDialog(page, "billing/cancel-plan");

  // A scheduled cancellation, written directly so nothing calls Stripe.
  await prisma.subscription.update({
    where: { id: subscriptionId },
    data: { cancelAtPeriodEnd: true },
  });
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Resume plan" }).waitFor();
  await page.screenshot({
    path: docsImagePath("billing/plan-canceled"),
    clip: { x: 0, y: 0, width, height: 420 },
  });
});
