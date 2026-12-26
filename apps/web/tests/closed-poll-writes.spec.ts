import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { InvitePage } from "./invite-page";
import { fromNow } from "./test-utils";

// The client hides the voting controls once a poll leaves "open". These
// tests pin the server-side rule behind that: a page opened while the poll
// was open goes stale when the organizer closes it, and every write it can
// still send has to be refused by the action. The database is the witness;
// the page may or may not have re-rendered by the time the refusal lands, so
// nothing here depends on what it shows afterwards.

// Submits a write and waits until the server refuses it because the poll is
// closed. The browser can abort the reply once the page has what it needs from
// it, and then Playwright has no body to read. So the page keeps its own copy:
// reading a clone to the end also keeps the reply from being aborted.
const expectRefusal = async (page: Page, submit: () => Promise<void>) => {
  const replies = await page.evaluateHandle(() => {
    const bodies: string[] = [];
    const originalFetch = window.fetch;
    window.fetch = async (input, init) => {
      const response = await originalFetch(input, init);
      if (new Headers(init?.headers).has("next-action")) {
        response
          .clone()
          .text()
          .then((body) => bodies.push(body));
      }
      return response;
    };
    return bodies;
  });

  await submit();
  await expect
    .poll(
      () =>
        replies.evaluate((bodies) =>
          bodies.some((body) => body.includes('"reason":"closed"')),
        ),
      { message: "the server refuses the write because the poll is closed" },
    )
    .toBe(true);
};

test.describe
  .serial("writes to a closed poll", () => {
    const pollId = `closed-poll-writes-${Date.now().toString(36)}`;
    let page: Page;
    let participantId: string;

    const closePoll = () =>
      prisma.poll.update({
        where: { id: pollId },
        data: { status: "closed", closedReason: "manual" },
      });

    // Each test starts from an open poll and a freshly loaded page, so the
    // controls it needs are on screen before the poll is closed behind it.
    const reopenPoll = async () => {
      await prisma.poll.update({
        where: { id: pollId },
        data: { status: "open", closedReason: null },
      });
      await page.goto(`/invite/${pollId}`);
      await expect(statusBar()).toContainText("Anne");
    };

    const statusBar = () => page.getByRole("region", { name: "Status" });

    test.beforeAll(async ({ browser }) => {
      await prisma.poll.create({
        data: {
          id: pollId,
          title: "Closed Poll Meetup",
          kind: "time",
          timeZone: "UTC",
          requireParticipantEmail: false,
          options: {
            create: [1, 2, 3].map((days) => ({
              startTime: fromNow({ days, startOfHour: true }),
              duration: 60,
            })),
          },
        },
      });

      page = await (await browser.newContext()).newPage();
      // A response added while the poll is open, so the edit paths below have
      // a real target that only the poll's status disqualifies.
      await page.goto(`/invite/${pollId}`);
      await new InvitePage(page).addParticipant("Anne");
      const participant = await prisma.participant.findFirstOrThrow({
        where: { pollId },
      });
      participantId = participant.id;
    });

    test.afterAll(async () => {
      await page?.context().close();
      await prisma.poll.deleteMany({ where: { id: pollId } });
    });

    test("a rename is refused", async () => {
      await reopenPoll();
      await statusBar().getByRole("button", { name: "Change name" }).click();
      const dialog = page.getByRole("dialog", { name: "Change name" });
      await dialog.getByLabel("Name").fill("Renamed");

      await closePoll();
      await expectRefusal(page, () =>
        dialog.getByRole("button", { name: "Save" }).click(),
      );

      const participant = await prisma.participant.findUniqueOrThrow({
        where: { id: participantId },
      });
      expect(participant.name).toBe("Anne");
    });

    test("a vote change is refused", async () => {
      await reopenPoll();
      const before = await prisma.vote.findMany({
        where: { participantId },
        orderBy: { optionId: "asc" },
      });
      await new InvitePage(page).answer(1, "Yes");

      await closePoll();
      await expectRefusal(page, () =>
        page.getByRole("button", { name: "Save changes" }).click(),
      );

      const after = await prisma.vote.findMany({
        where: { participantId },
        orderBy: { optionId: "asc" },
      });
      expect(after).toEqual(before);
    });

    test("a delete is refused", async () => {
      await reopenPoll();
      await statusBar()
        .getByRole("button", { name: "Delete response" })
        .click();
      const dialog = page.getByRole("dialog", { name: "Delete your answers?" });

      await closePoll();
      await expectRefusal(page, () =>
        dialog.getByRole("button", { name: "Delete" }).click(),
      );

      expect(
        await prisma.participant.count({ where: { id: participantId } }),
      ).toBe(1);
    });

    test("a new response is refused", async ({ browser }) => {
      await reopenPoll();
      const context = await browser.newContext();
      const visitor = await context.newPage();
      await visitor.goto(`/invite/${pollId}`);
      await new InvitePage(visitor).answer(0, "Yes");
      await visitor.getByRole("button", { name: "Continue" }).click();
      await visitor.getByLabel("Name").fill("Late");

      await closePoll();
      await expectRefusal(visitor, () =>
        visitor.getByRole("button", { name: "Confirm" }).click(),
      );
      expect(await prisma.participant.count({ where: { pollId } })).toBe(1);
      await context.close();
    });

    test("a response is still accepted while the poll is open", async ({
      browser,
    }) => {
      await reopenPoll();
      const context = await browser.newContext();
      const visitor = await context.newPage();
      await visitor.goto(`/invite/${pollId}`);
      await new InvitePage(visitor).addParticipant("Ben");
      expect(await prisma.participant.count({ where: { pollId } })).toBe(2);
      await context.close();
    });
  });
