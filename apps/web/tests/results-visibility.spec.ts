import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { Effect } from "effect";
import { updatePoll } from "@/features/poll/mutations";
import { Database } from "@/lib/effect/db";
import { NewPollPage } from "./new-poll-page";
import {
  createUserInDb,
  loginWithEmail,
  upgradeSpaceToPro,
} from "./test-utils";

/**
 * The Show results setting as the host uses it. What participants then see is
 * covered by the invite ballot spec.
 */

const HOST_EMAIL = "results-visibility-host@rallly.co";
const YEAR = new Date().getFullYear() + 1;

async function cleanup() {
  await prisma.scheduledEvent.deleteMany({
    where: { user: { email: HOST_EMAIL } },
  });
  await prisma.poll.deleteMany({ where: { user: { email: HOST_EMAIL } } });
  await prisma.user.deleteMany({ where: { email: HOST_EMAIL } });
}

async function createProHost() {
  const user = await createUserInDb({
    email: HOST_EMAIL,
    name: "Results Host",
  });
  const space = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  await upgradeSpaceToPro({ spaceId: space.id, userId: user.id, seats: 1 });
  return { user, space };
}

const settingsSelect = {
  resultsVisibility: true,
  hideScores: true,
  hideParticipants: true,
  disableComments: true,
} as const;

test.describe("show results setting", () => {
  test.beforeEach(cleanup);
  test.afterAll(cleanup);

  test("is saved with a new poll", async ({ page }) => {
    const { user } = await createProHost();
    await loginWithEmail(page, { email: HOST_EMAIL });
    const newPollPage = new NewPollPage(page);
    await newPollPage.goto();
    await page.getByRole("combobox", { name: "Show results" }).click();
    await page.getByRole("option", { name: "After they respond" }).click();
    await newPollPage.create({ name: "After responding poll" });

    expect(
      await prisma.poll.findFirstOrThrow({
        where: { userId: user.id },
        select: settingsSelect,
      }),
    ).toEqual({
      resultsVisibility: "afterResponse",
      hideScores: true,
      hideParticipants: false,
      disableComments: true,
    });
  });

  test("never keeps participants apart from edit to scheduled event", async ({
    page,
  }) => {
    const { user, space } = await createProHost();
    const { id: pollId } = await prisma.poll.create({
      data: {
        id: `results-visibility-${Date.now()}`,
        title: "Candidate availability",
        kind: "time",
        userId: user.id,
        spaceId: space.id,
        timeZone: "Europe/London",
        disableComments: false,
        options: {
          create: {
            startTime: new Date(`${YEAR}-09-10T09:00:00.000Z`),
            duration: 60,
          },
        },
      },
    });
    const option = await prisma.option.findFirstOrThrow({ where: { pollId } });
    await prisma.participant.create({
      data: {
        name: "Alice",
        token: `${pollId}-token`,
        pollId,
        votes: { create: { optionId: option.id, pollId, type: "yes" } },
      },
    });
    const readSettings = () =>
      prisma.poll.findUniqueOrThrow({
        where: { id: pollId },
        select: settingsSelect,
      });
    const fullyHidden = {
      resultsVisibility: "never",
      hideScores: true,
      hideParticipants: true,
      disableComments: true,
    };

    await loginWithEmail(page, { email: HOST_EMAIL });
    await page.goto(`/poll/${pollId}/edit`);
    await page.getByRole("combobox", { name: "Show results" }).click();
    await page.getByRole("option", { name: "Never" }).click();
    await expect(
      page.getByRole("switch", { name: "Hide participant names" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(new RegExp(`${pollId}$`));
    expect(await readSettings()).toEqual(fullyHidden);

    // A page loaded before the setting had three values sends the boolean.
    // Nothing it sends can reveal the participants again.
    const legacySave = await Effect.runPromise(
      updatePoll({
        userId: user.id,
        input: {
          pollId,
          hideScores: true,
          hideParticipants: false,
          disableComments: false,
        },
      }).pipe(Effect.provide(Database.layer(() => prisma))),
    );
    expect(legacySave?.ok).toBe(true);
    expect(await readSettings()).toEqual(fullyHidden);

    // The host still sees everyone.
    await page.goto(`/polls/${pollId}/results`);
    await page.getByRole("button", { name: /^Pick .*September 10/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /^Finalize/ }).click();
    await expect(dialog.getByText("Date scheduled")).toBeVisible();
    const { scheduledEvent } = await prisma.poll.findUniqueOrThrow({
      where: { id: pollId },
      select: { scheduledEvent: { select: { hideAttendees: true } } },
    });
    expect(scheduledEvent?.hideAttendees).toBe(true);
  });

  test("never holds against a page left open and flags stored by older code", async ({
    page,
  }) => {
    const { user, space } = await createProHost();
    const { id: pollId } = await prisma.poll.create({
      data: {
        id: `results-visibility-stale-${Date.now()}`,
        title: "Stale settings",
        kind: "time",
        userId: user.id,
        spaceId: space.id,
        timeZone: "Europe/London",
        requireParticipantEmail: false,
        disableComments: false,
        options: {
          create: {
            startTime: new Date(`${YEAR}-09-10T09:00:00.000Z`),
            duration: 60,
          },
        },
        comments: {
          create: { authorName: "Alice", content: "Works for my team" },
        },
      },
    });

    await loginWithEmail(page, { email: HOST_EMAIL });
    await page.goto(`/poll/${pollId}/edit`);
    const requireEmail = page.getByRole("switch", { name: /require email/i });
    await requireEmail.click();
    await expect(requireEmail).toBeChecked();

    // Someone else picks Never while this page is open. The flags are left
    // as code from before the setting would store them.
    await prisma.poll.update({
      where: { id: pollId },
      data: { resultsVisibility: "never", hideScores: true },
    });

    const invitePage = await page.context().newPage();
    await invitePage.goto(`/invite/${pollId}`);
    await expect(
      invitePage.getByRole("heading", { name: "Stale settings" }),
    ).toBeVisible();
    await expect(
      invitePage.getByRole("button", { name: "Comments" }),
    ).toBeVisible();
    // Names are hidden, so other people's comments are not sent.
    expect(await invitePage.content()).not.toContain("Works for my team");

    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(new RegExp(`${pollId}$`));
    expect(
      await prisma.poll.findUniqueOrThrow({
        where: { id: pollId },
        select: { ...settingsSelect, requireParticipantEmail: true },
      }),
    ).toEqual({
      resultsVisibility: "never",
      hideScores: true,
      hideParticipants: true,
      disableComments: false,
      requireParticipantEmail: true,
    });
  });

  test("leaving never does not reveal names or comments by itself", async () => {
    const { user, space } = await createProHost();
    // The flags as code from before the setting could have stored them.
    const { id: pollId } = await prisma.poll.create({
      data: {
        id: `results-visibility-leave-${Date.now()}`,
        title: "Leaving never",
        kind: "time",
        timeZone: "Europe/London",
        userId: user.id,
        spaceId: space.id,
        resultsVisibility: "never",
        hideScores: true,
        hideParticipants: false,
        disableComments: false,
        options: {
          create: {
            startTime: new Date(`${YEAR}-09-10T09:00:00.000Z`),
            duration: 60,
          },
        },
      },
    });

    const save = await Effect.runPromise(
      updatePoll({
        userId: user.id,
        input: { pollId, resultsVisibility: "always" },
      }).pipe(Effect.provide(Database.layer(() => prisma))),
    );
    expect(save).toMatchObject({ ok: true });
    expect(
      await prisma.poll.findUniqueOrThrow({
        where: { id: pollId },
        select: settingsSelect,
      }),
    ).toEqual({
      resultsVisibility: "always",
      hideScores: false,
      hideParticipants: true,
      disableComments: true,
    });
  });

  test("an unrelated edit keeps comments on an older poll that hides names", async () => {
    const { user, space } = await createProHost();
    const { id: pollId } = await prisma.poll.create({
      data: {
        id: `results-visibility-older-${Date.now()}`,
        title: "Older poll",
        kind: "time",
        timeZone: "Europe/London",
        userId: user.id,
        spaceId: space.id,
        hideParticipants: true,
        disableComments: false,
        options: {
          create: {
            startTime: new Date(`${YEAR}-09-10T09:00:00.000Z`),
            duration: 60,
          },
        },
      },
    });
    const save = (input: { title?: string; hideParticipants?: boolean }) =>
      Effect.runPromise(
        updatePoll({ userId: user.id, input: { pollId, ...input } }).pipe(
          Effect.provide(Database.layer(() => prisma)),
        ),
      );
    const readDisabled = async () =>
      (await prisma.poll.findUniqueOrThrow({ where: { id: pollId } }))
        .disableComments;

    expect(await save({ title: "Renamed" })).toMatchObject({ ok: true });
    expect(await readDisabled()).toBe(false);
    expect(await save({ hideParticipants: true })).toMatchObject({ ok: true });
    expect(await readDisabled()).toBe(true);
  });
});
