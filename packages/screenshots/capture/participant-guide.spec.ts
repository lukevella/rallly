import path from "node:path";
import type { Page } from "@playwright/test";
import { test } from "@playwright/test";
import { prisma } from "@rallly/database";
import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";
import { customAlphabet } from "nanoid";

dayjs.extend(utc);
dayjs.extend(timezone);

// The browser context renders in this zone, so slots are built in it too:
// the runner's own clock would shift every displayed time.
const timeZone = "Europe/London";

/**
 * The screenshots in docs/guide/participant-guide.mdx, taken as a guest
 * walking through a response on the invite page. Written straight into the
 * docs so a UI change is a re-run away from the guide.
 */

const pollId = "screenshot-participant-guide";

// Mirrors generateAccessToken in apps/web/src/features/poll/utils.ts, which
// this package cannot import. Participant.token has no DB default.
const generateAccessToken = customAlphabet(
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
  32,
);

const participants: {
  name: string;
  email: string;
  votes: ("yes" | "no" | "ifNeedBe")[];
}[] = [
  {
    name: "Maria Lopez",
    email: "maria@example.org",
    votes: ["yes", "yes", "no", "yes", "ifNeedBe", "no"],
  },
  {
    name: "Samuel Osei",
    email: "samuel@example.org",
    votes: ["yes", "no", "yes", "yes", "no", "yes"],
  },
  {
    name: "Hannah Becker",
    email: "hannah@example.org",
    votes: ["ifNeedBe", "yes", "no", "yes", "yes", "no"],
  },
  {
    name: "David Chen",
    email: "david@example.org",
    votes: ["yes", "no", "no", "ifNeedBe", "yes", "yes"],
  },
];

const docsImage = (name: string) =>
  path.join(__dirname, "../../../apps/docs/images/guide", `${name}.png`);

test.use({
  viewport: { width: 1182, height: 960 },
  deviceScaleFactor: 2,
  timezoneId: timeZone,
});

const organizerId = "user-1";
let organizerName: string | undefined;

test.beforeAll(async () => {
  await prisma.poll.deleteMany({ where: { id: pollId } });

  // The page names its organizer; the seeded name reads as a test account.
  const organizer = await prisma.user.findUniqueOrThrow({
    where: { id: organizerId },
    select: { name: true },
  });
  organizerName = organizer.name;
  await prisma.user.update({
    where: { id: organizerId },
    data: { name: "Alex Morgan" },
  });

  // A Monday in next month's second week, so every option is a weekday
  // and the list reads as one month.
  const eighth = dayjs()
    .tz(timeZone)
    .add(1, "month")
    .startOf("month")
    .add(7, "day");
  const base = eighth.add((8 - eighth.day()) % 7, "day");
  const slot = (day: number, hour: number, minute: number) => ({
    startTime: base
      .add(day, "day")
      .hour(hour)
      .minute(minute)
      .second(0)
      .toDate(),
    duration: 90,
  });

  const poll = await prisma.poll.create({
    data: {
      id: pollId,
      title: "Board meeting, Q1",
      description:
        "Time to plan our first board meeting of the year. Please mark every time you could join, even if it isn't ideal. Responses by Friday, please.",
      location: "Community Center, Room 2",
      userId: organizerId,
      spaceId: "space-1",
      status: "open",
      timeZone,
      options: {
        create: [
          slot(0, 12, 0),
          slot(1, 17, 30),
          slot(3, 9, 30),
          slot(7, 12, 0),
          slot(9, 18, 0),
          slot(10, 9, 30),
        ],
      },
      participants: {
        create: participants.map(({ name, email }) => ({
          name,
          email,
          token: generateAccessToken(),
        })),
      },
    },
    include: { options: true, participants: true },
  });

  const options = [...poll.options].sort(
    (a, b) => a.startTime.getTime() - b.startTime.getTime(),
  );

  await prisma.vote.createMany({
    data: poll.participants.flatMap((participant) => {
      const votes =
        participants.find((p) => p.name === participant.name)?.votes ?? [];
      return options.map((option, i) => ({
        optionId: option.id,
        participantId: participant.id,
        pollId: poll.id,
        type: votes[i] ?? "yes",
      }));
    }),
  });
});

test.afterAll(async () => {
  try {
    await prisma.poll.deleteMany({ where: { id: pollId } });
  } finally {
    if (organizerName !== undefined) {
      await prisma.user.update({
        where: { id: organizerId },
        data: { name: organizerName },
      });
    }
  }
});

// Waits for every finite animation and transition on the page to end, so a
// capture never lands mid slide or mid fade.
async function settle(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect?.getComputedTiming().endTime !==
            Number.POSITIVE_INFINITY,
        )
        .map((animation) => animation.finished.catch(() => {})),
    ),
  );
}

async function openInvite(page: Page) {
  await page.goto(`/invite/${pollId}`);
  await page.locator("fieldset").first().waitFor();
  await page.waitForLoadState("networkidle");
  await settle(page);
}

test("participant guide", async ({ page }) => {
  await openInvite(page);

  // Each row cycles yes, if need be, no when selected.
  const rows = page.locator("fieldset:not([disabled])");
  const answers = ["yes", "yes", "no", "ifNeedBe", "no", "yes"] as const;
  const clicks = { yes: 1, ifNeedBe: 2, no: 3 };
  for (const [i, answer] of answers.entries()) {
    for (let n = 0; n < clicks[answer]; n++) {
      await rows.nth(i).getByTestId("option-time").click();
    }
  }
  await page.mouse.move(0, 0);
  await settle(page);
  await page.screenshot({ path: docsImage("vote-choose") });

  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("Who are you?").waitFor();
  await page.getByLabel("Name").fill("Jordan Lee");
  await page.getByLabel(/^Email/).fill("jordan@example.org");
  await settle(page);
  await page.screenshot({ path: docsImage("vote-details") });

  await page.getByRole("button", { name: "Confirm" }).click();
  await page.getByText("Thanks, Jordan Lee").waitFor();
  await settle(page);
  await page.screenshot({ path: docsImage("vote-saved") });

  await page.getByRole("button", { name: "View or change response" }).click();
  await page.locator("fieldset").first().waitFor();
  await settle(page);
  await page.screenshot({ path: docsImage("vote-change") });
});

test("request edit link", async ({ page }) => {
  // A fresh context: the browser no longer recognizes the voter.
  await openInvite(page);
  await page.getByRole("button", { name: "Already voted?" }).click();
  const sheet = page.getByRole("dialog", { name: "Already voted?" });
  await sheet.getByLabel("Email").fill("jordan@example.org");
  await settle(page);
  await page.screenshot({ path: docsImage("vote-request-edit-link") });
});
