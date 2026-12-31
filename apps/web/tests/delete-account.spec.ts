import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { prisma } from "@rallly/database";
import { getCode, getMessages } from "@rallly/test-helpers";
import { Effect } from "effect";
import { deleteSpace } from "@/features/space/mutations";
import { Database } from "@/lib/effect/db";
import { createUserInDb, loginWithEmail } from "./test-utils";

const runId = Date.now().toString(36);
const createdUserIds: string[] = [];

async function createUser(name: string) {
  const email = `${name}-${runId}@example.com`;
  const user = await createUserInDb({ email, name });
  createdUserIds.push(user.id);
  return { id: user.id, email };
}

/** One of everything a member can create in a space. */
async function createContent({
  spaceId,
  userId,
  attendee,
}: {
  spaceId: string;
  userId: string | null;
  attendee?: string;
}) {
  const id = randomUUID();
  await prisma.poll.create({ data: { id, title: "Poll", spaceId, userId } });
  await prisma.scheduledEvent.create({
    data: {
      id,
      uid: id,
      title: "Event",
      start: new Date("2030-01-01T10:00:00Z"),
      end: new Date("2030-01-01T11:00:00Z"),
      spaceId,
      userId,
      ...(attendee && {
        invites: {
          create: {
            uid: randomUUID(),
            token: randomUUID(),
            inviteeName: "Attendee",
            inviteeEmail: attendee,
            status: "accepted",
          },
        },
      }),
    },
  });
  await prisma.poll.update({
    where: { id },
    data: { scheduledEventId: id },
  });
  await prisma.eventType.create({
    data: { id, name: "Event type", duration: 30, spaceId, hostId: userId },
  });
  await prisma.sheet.create({
    data: { id, title: "Sheet", urlId: id, spaceId, hostId: userId },
  });
  return id;
}

/** Who each of them belongs to, undefined for one that is gone. */
async function ownersOf(id: string) {
  const [poll, event, eventType, sheet] = await Promise.all([
    prisma.poll.findUnique({ where: { id } }),
    prisma.scheduledEvent.findUnique({ where: { id } }),
    prisma.eventType.findUnique({ where: { id } }),
    prisma.sheet.findUnique({ where: { id } }),
  ]);
  return [poll?.userId, event?.userId, eventType?.hostId, sheet?.hostId];
}

const gone = Array(4).fill(undefined);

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
              // As the app saves them: nobody's in a shared space.
              createdById: shared ? null : user.id,
            },
          },
        },
      }),
    ),
  );
  const ownSpace = await prisma.space.findFirstOrThrow({
    where: { ownerId: user.id },
  });
  const attendee = `attendee-${runId}@example.com`;
  const left = await createContent({
    spaceId: privateSpace.id,
    userId: user.id,
    attendee,
  });
  await prisma.poll.update({
    where: { id: left },
    data: { status: "scheduled" },
  });
  const colleagues = await createContent({
    spaceId: sharedSpace.id,
    userId: colleague.id,
  });
  // In the user's space: their own, a member's and nobody's.
  const lost = await Promise.all(
    [user.id, colleague.id, null].map((userId) =>
      createContent({ spaceId: ownSpace.id, userId }),
    ),
  );
  const outside = randomUUID();
  await prisma.poll.create({
    data: { id: outside, title: "Outside a space", userId: user.id },
  });

  await loginWithEmail(page, { email: user.email });
  await page.goto("/settings/profile");
  await page.getByRole("button", { name: "Delete account" }).click();

  const dialog = page.getByRole("dialog");
  // What goes: everyone's in the user's space, their event in the colleague's,
  // and the poll outside a space.
  await expect(dialog.getByText("4 active polls")).toBeVisible();
  await expect(dialog.getByText("4 upcoming events")).toBeVisible();
  await expect(dialog.getByText("will stay there")).toBeVisible();
  const sendCode = dialog.getByRole("button", { name: "Send code" });
  const input = dialog.getByRole("textbox", { name: "Verification code" });
  const confirm = dialog.getByRole("button", { name: "Delete account" });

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
  // Only the event goes; the rest stays for an admin to assign.
  expect(await ownersOf(left)).toEqual([null, undefined, null, null]);
  // Its poll was booked as that event, so it is closed rather than left
  // scheduled without a date.
  expect(
    await prisma.poll.findUnique({
      where: { id: left },
      select: {
        status: true,
        scheduledEventId: true,
        activities: { select: { type: true, userId: true } },
      },
    }),
  ).toEqual({
    status: "closed",
    scheduledEventId: null,
    activities: [{ type: "poll_closed", userId: null }],
  });
  // The colleague hears about the space where something was left, once.
  await expect
    .poll(() =>
      prisma.queuedEmail.findMany({
        where: { kind: "content_unassigned", userId: colleague.id },
        select: { subjectId: true },
      }),
    )
    .toEqual([{ subjectId: privateSpace.id }]);
  expect(await ownersOf(colleagues)).toEqual(Array(4).fill(colleague.id));
  for (const id of lost) {
    expect(await ownersOf(id)).toEqual(gone);
  }
  expect(await prisma.poll.count({ where: { id: outside } })).toBe(0);
  // The shared space's contacts stay; the user's own go.
  expect(
    await prisma.contact.findMany({
      where: { spaceId: { in: [sharedSpace.id, privateSpace.id] } },
      select: { spaceId: true, createdById: true },
    }),
  ).toEqual([{ spaceId: sharedSpace.id, createdById: null }]);
  await page.waitForURL(/\/login/);
  // The event is gone without a word to its attendees.
  expect(
    (await getMessages()).messages.filter(({ To }) =>
      To.some(({ Address }) => Address === attendee),
    ),
  ).toEqual([]);
});

test("deletes everything in a space along with it", async () => {
  const user = await createUser("space-owner");
  const { id: spaceId } = await prisma.space.create({
    data: { name: "Doomed", ownerId: user.id },
  });
  const content = await Promise.all(
    [user.id, null].map((userId) => createContent({ spaceId, userId })),
  );
  await Effect.runPromise(
    deleteSpace({ spaceId }).pipe(Effect.provide(Database.layer(() => prisma))),
  );
  for (const id of content) {
    expect(await ownersOf(id)).toEqual(gone);
  }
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
