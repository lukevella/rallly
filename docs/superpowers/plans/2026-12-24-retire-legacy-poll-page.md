# Retire the Legacy Poll Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the guest admin page at `/poll/[urlId]` and send guests to a login page that names their poll and the reason to log in.

**Architecture:** `/poll/[urlId]` becomes a redirect to `/polls/[pollId]`, which already sends guests to login. The login page reads the poll from `redirectTo` and names it only when the current guest session owns it. The edit page keeps its URL, gets its own layout and requires an account. Existing account linking moves the guest's polls; it does not change.

**Tech Stack:** Next.js 16 App Router, React 19, better-auth, i18next (ICU), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-retire-legacy-poll-page-design.md`

## Global Constraints

- All paths are relative to `apps/web` unless they start with `docs/`.
- Read the root `CLAUDE.md` first. Its layering, loader, i18n and commit rules apply to every task.
- UI copy is sentence case. Copy in this plan is exact.
- Components that can render on `/invite/[urlId]` use the `invite` namespace. All others use `app`.
- Never hand-edit locale files. Run `pnpm i18n:scan` for new keys and `pnpm --filter @rallly/web i18n:sync` for changed English defaults. Never edit non-English files.
- Do not change the access rule of any server action.
- Links for guests go to `/login?redirectTo=<encoded /polls/[id]>`, never to `/polls/[id]`.
- Keep the PostHog event names `poll_creation:manage_link_click` and `poll_vote:admin_bar_manage_click`.
- The dev database is shared. Never run `pnpm db:reset`. Tests delete the rows they create.
- Gitmoji commit messages. Do not push.
- Run one spec with `pnpm --filter @rallly/web test:integration tests/<file>`, and one unit test with `pnpm --filter @rallly/web test:unit <file>`.

## Review Focus

1. A poll title with markup or braces (`Q1 <Team> & {lunch}`): the login page shows it literally. Task 1.
2. `redirectTo` names a poll the visitor does not own, is repeated, or is malformed: the usual login page, no title, no error. Task 1.
3. A guest registers a new account, which has no space until setup: the poll is in the new space after setup. Task 4.
4. A guest opens an old link to a poll that was deleted: 404, not a login page. Task 4.
5. A user opens an old `/poll/[id]` link after login moved the poll: `/polls/[id]`. Task 4.

---

### Task 1: Login page names the guest's poll

**Files:**
- Modify: `src/features/poll/utils.ts`, `src/features/poll/loaders.ts`, `src/app/(auth)/login/page.tsx`
- Create: `src/app/(auth)/login/components/guest-poll-description.tsx`
- Test: `src/features/poll/utils.test.ts`, `tests/guest-poll-login.spec.ts` (new)

**Interfaces:**
- Produces: `getManagedPollIdFromPath(path: unknown): string | null` in `utils.ts`
- Produces: `loadOptionalGuestPollTitle(pollId: string): Promise<string | null>` in `loaders.ts`

- [ ] **Step 1: Write the failing unit test**

```ts
describe("getManagedPollIdFromPath", () => {
  it.each([
    ["/polls/abc123", "abc123"],
    ["/polls/abc123/results", null],
    ["/polls", null],
    ["/poll/abc123", null],
    ["https://evil.com/polls/abc123", null],
    ["//evil.com/polls/abc123", null],
    [["/polls/a", "/polls/b"], null],
    [undefined, null],
  ])("%j -> %j", (path, expected) => {
    expect(getManagedPollIdFromPath(path)).toBe(expected);
  });
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, `getManagedPollIdFromPath` is not exported.
- [ ] **Step 3: Implement `getManagedPollIdFromPath`** with one anchored pattern, `/^\/polls\/([\w-]+)$/`. A non-string returns null.
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Write the failing e2e tests** in `tests/guest-poll-login.spec.ts`. Create the poll with `NewPollPage.create({ name: "Q1 <Team> & {lunch}" })`, and read its id from the database by title and `user: { isAnonymous: true }`, not from the URL.
  - `"the login page names the guest's own poll"`: same browser, `/login?redirectTo=%2Fpolls%2F<id>`. `getByText("Log in or create an account to manage Q1 <Team> & {lunch}. Your poll will be added to your account.")` is visible.
  - `"another visitor sees the usual login page"`: new context, same URL. `getByText("Log in to your account or create a new one")` is visible and the title has count 0.
  - `"a repeated redirectTo shows the usual login page"`: `/login?redirectTo=%2Fpolls%2F<id>&redirectTo=%2Fpolls`. Usual text is visible.
- [ ] **Step 6: Run them.** Expected: the first test FAILS on the missing text.
- [ ] **Step 7: Implement `loadOptionalGuestPollTitle`**, wrapped in `cache`. It returns the title only if the session user has `isGuest` true and `canUserManagePoll(user, poll)` is true, using `loadPollDetails` for the poll. Otherwise it returns null.
- [ ] **Step 8: Implement `GuestPollDescription({ title, isRegistrationEnabled })`** as a server component with `TransWithoutContext`, and render it in place of the description when the title is not null and at least one login method is configured. Keep the "Welcome" heading.

  | Registration | Key | Copy |
  | -- | -- | -- |
  | On | `loginToManagePollDescription` | `Log in or create an account to manage <poll/>. Your poll will be added to your account.` |
  | Off | `loginToManagePollDescriptionNoSignUp` | `Log in to manage <poll/>. Your poll will be added to your account.` |

  `<poll/>` maps to a local component that takes `title` as a prop and renders it in `<strong className="text-foreground">`. Do not interpolate the title: `Trans` would parse its markup.
- [ ] **Step 9: Run `pnpm i18n:scan`, the unit test and the spec.** Expected: PASS.
- [ ] **Step 10: Commit** `✨ Name the guest's poll on the login page`

### Task 2: The edit page stands alone and requires an account

**Files:**
- Create: `src/app/(optional-space)/poll/[urlId]/(edit)/edit/layout.tsx`
- Modify: `src/app/(optional-space)/poll/[urlId]/(edit)/edit/page.tsx`, `src/features/poll/loaders.ts` (`loadPollConferencingOptions`), `src/features/poll/components/polls-list.tsx:157`, `src/features/poll/components/poll-admin-menu.tsx:106`
- Create: `src/features/poll/components/edit-poll-layout.tsx`
- Test: `tests/edit-options.spec.ts`

**Interfaces:**
- Produces: `EditPollLayout({ children }: React.PropsWithChildren)`, a client component that reads `usePoll()`
- Until Task 4, the parent `poll/[urlId]/layout.tsx` still wraps this route. To avoid two headers, move that file and `admin-page*.tsx`, `guest-poll-alert.tsx`, `page.tsx` and `loading.tsx` into a sibling route group, `poll/[urlId]/(legacy)/`. The URL does not change.

- [ ] **Step 1: Write the failing test** in `tests/edit-options.spec.ts`, `"a guest who opens the edit page goes to login"`: a guest creates a poll, opens `/poll/<id>/edit`, and `toHaveURL` matches `/login?redirectTo=%2Fpoll%2F<id>%2Fedit`.
- [ ] **Step 2: Run it.** Expected: FAIL, the edit form opens.
- [ ] **Step 3: Implement the route.**
  - Layout and page use `loadManagedPoll` in place of `loadAdminPoll`, and so does `loadPollConferencingOptions`.
  - The layout keeps the `TierProvider`, `PollProvider` and `generateMetadata` that the old layout had.
  - `EditPollLayout` renders `PollPageShell` with the breadcrumb Polls > title, where the title links to `/polls/<id>`, and `UserDropdown` as the only action. It wraps its children in `ModalProvider`. `EditPoll` needs no other legacy context.
- [ ] **Step 4: Always return to the poll page.** Remove `searchParams` from the page, set `returnHref` to `/polls/${urlId}`, and remove `?from=admin` from both links.
- [ ] **Step 5: Move the first two describes to a signed-in host.** Use `createUserInDb` and `loginWithEmail`, then create the poll. Add "Mark" and his votes with Prisma, voting yes on the first and third options. Open the editor with the "Poll options" button and the "Edit" menu item. Keep every existing assertion. After Save, assert the URL is `/polls/<id>`.
- [ ] **Step 6: Run `tests/edit-options.spec.ts`, `tests/conferencing.spec.ts` and `tests/mixed-poll-options.spec.ts`.** Expected: PASS.
- [ ] **Step 7: Commit** `♻️ Give the edit page its own layout and require an account`

### Task 3: Move the other tests off the legacy page

The legacy page still works in this task, so each spec must pass before and after Task 4.

**Files:**
- Modify: `tests/new-poll-page.ts`, `tests/poll-page.ts`
- Modify: `tests/closed-poll-writes.spec.ts`, `tests/comments-disabled.spec.ts`, `tests/vote-and-comment.spec.ts`, `tests/create-delete-poll.spec.ts`, `tests/accessibility.spec.ts`, `tests/open-poll-limit.spec.ts`, `tests/guest-poll-recovery.spec.ts`, `tests/guest-to-user-migration.spec.ts`, `tests/invite-ballot.spec.ts`

**Interfaces:**
- Produces: `NewPollPage.create(...): Promise<PollPage>`, where `PollPage` has `readonly pollId: string`. A guest ends on the "Poll created" dialog, with no navigation. A signed-in host ends on `/polls/<id>`, as now.

- [ ] **Step 1: Change the helpers.** Remove the final `goto` from `create`. Give `PollPage` the `pollId`. Remove `addComment`, `addParticipant` and `editOptions`, and the legacy branches of `copyInviteLink` and `openShareDialog`.
- [ ] **Step 2: Replace each poll id read from a `/poll/` URL** with `pollPage.pollId`.
- [ ] **Step 3: Rewrite the specs that used legacy controls.**

  | Spec | New setup | Must still prove |
  | -- | -- | -- |
  | `closed-poll-writes` | A participant on `/invite/<id>` who responded in the same browser | Rename, vote change, delete and new response are refused after the poll closes, with the same database assertions; a response to an open poll is accepted |
  | `comments-disabled` | A visitor on `/invite/<id>` with the comment form open | The comment is refused and the count is 0; with comments on, the count is 1 |
  | `vote-and-comment` | A signed-in host | Confirmation email, edit from the emailed link, and "Copy edit link" on `/polls/<id>` gives the emailed URL |
  | `create-delete-poll` | A signed-in host, "Poll options" > "Delete" | `requireParticipantEmail` is stored; one `poll_deleted` activity; the host ends on `/polls` |

  In `vote-and-comment`, delete the comment test (`invite-ballot.spec.ts` covers comments) and the finalize test (Task 4 replaces it).
- [ ] **Step 4: Point the guest login steps at the login page.** In `guest-to-user-migration` and `open-poll-limit`, replace the click on the legacy alert's link with `page.goto` to `/login?redirectTo=%2Fpolls%2F<id>`.
- [ ] **Step 5: Run every spec in this task, plus `email-invites`, `list-unsubscribe` and `conferencing`.** Expected: PASS.
- [ ] **Step 6: Commit** `✅ Move tests off the legacy poll page`

### Task 4: Replace the page with a redirect and update the guest links

**Files:**
- Delete: `src/app/(optional-space)/poll/[urlId]/(legacy)/` except `page.tsx`
- Modify: `(legacy)/page.tsx`, moved back to `src/app/(optional-space)/poll/[urlId]/page.tsx`
- Modify: `src/features/poll/components/poll-created-dialog.tsx`, `src/features/poll/components/recovery-email-dialog.tsx`, `src/app/invite/[urlId]/components/admin-bar.tsx`, `src/components/invite-frame/manage-access-bar.tsx`, `src/features/poll/mutations.ts` (`revalidatePollPages`)
- Test: `tests/guest-poll-login.spec.ts`, `tests/guest-to-user-migration.spec.ts`, `tests/invite-ballot.spec.ts`, `tests/new-poll-page.ts`

**Interfaces:**
- Consumes: `PollPage.pollId` from Task 3 and the login text from Task 1
- Produces: `ManageAccessBar({ children, message }: { children: React.ReactNode; message?: React.ReactNode })`; without `message` it shows "You have manage access"

- [ ] **Step 1: Write the failing tests.**
  - `guest-poll-login`, `"an old link sends the guest to login"`: `/poll/<id>` ends on `/login?redirectTo=%2Fpolls%2F<id>`, and the poll's name is visible.
  - `guest-poll-login`, `"an old link sends a stranger to the invite page"`: new context, `/poll/<id>` ends on `/invite/<id>`.
  - `guest-poll-login`, `"an old link to a deleted poll is a 404"`: set `deleted: true`; the guest's `goto` response has status 404 or the not-found page is visible, and the URL is not `/login`.
  - `guest-to-user-migration`: start both tests from the dialog's "Log in to manage" link. Then assert that `/poll/<id>` ends on `/polls/<id>`, and that `poll.spaceId` is set.
  - `invite-ballot`, rename the legacy test to `"a guest who created the poll is asked to log in"`: the bar shows "You created this poll", and its "Log in to manage" link has `href` `/login?redirectTo=%2Fpolls%2F<id>`.
  - `new-poll-page.ts`: the dialog's link is named "Log in to manage" and has the same `href`.
- [ ] **Step 2: Run the three specs.** Expected: FAIL on the new links and redirects.
- [ ] **Step 3: Implement the redirect page.** Under `<Suspense>`, await `loadAdminPoll(urlId)`, then `redirect(`/polls/${poll.id}`)`. `loadAdminPoll` keeps the 404 and the invite page redirect. `/polls/[id]` sends a guest to login.
- [ ] **Step 4: Update the links and copy.**

  | Place | Namespace, key | Copy |
  | -- | -- | -- |
  | Poll created dialog | `app`, `logInToManage` | `Log in to manage` |
  | Invite bar button, guest | `invite`, `logInToManage` | `Log in to manage` |
  | Invite bar text, guest | `invite`, `voteAdminBarCreatedPoll` | `You created this poll` |
  | Recovery email dialog | `app`, `recoveryEmailDialogDescription` | `To manage your poll, log in with this email. You can do this from any device.` |

  Members and the claim mode of the bar do not change. Update the comments that mention the legacy page.
- [ ] **Step 5: Remove the `/(optional-space)/poll/[urlId]` line from `revalidatePollPages`** and correct its comment. The remaining `revalidatePath` still refreshes the page that called the action.
- [ ] **Step 6: Run `pnpm i18n:scan` and `pnpm --filter @rallly/web i18n:sync`.** Expected: only English files change.
- [ ] **Step 7: Run the three specs, plus `guest-poll-recovery`, `poll-access-after-removal`, `poll-space-tier` and `open-poll-limit`.** Expected: PASS.
- [ ] **Step 8: Commit** `🔥 Replace the legacy poll page with a redirect to login`

### Task 5: Delete the unused code

**Files (delete, after a search confirms no import remains):**
- `src/components/`: `clock.tsx`, `register-link.tsx`, `scroll-container.tsx`, `time-format-picker.tsx`
- `src/features/space/components/remove-attribution-popover.tsx`
- `src/features/poll/components/`: `comments-sheet`, `desktop-poll`, `event-card`, `manage-poll`, `mobile-poll`, `new-participant-modal`, `participant-note`, `participant`, `poll-branding`, `poll-context-provider`, `poll-footer`, `poll-layout`, `poll-outcome`, `poll-primary-actions`, `responsive-results`, `score-summary`, `visibility`, `vote-breakdown-dialog`, `vote-segmented-control`, `vote-selector`, `voting-footer`, `voting-form`, `you-avatar` (all `.tsx`), `use-poll-scores.ts`
- `src/features/poll/components/desktop-poll/` and `src/features/poll/components/mobile-poll/`
- Keep `manage-poll/use-csv-exporter.ts`, which the poll page uses.

**Files (trim to what is still imported):**
- `poll-context.tsx`: keep `createOptionsContextValue` and what it needs. `poll-context.test.ts` must still pass unchanged.
- `use-poll-actions.ts`, `src/features/poll/client.tsx`: remove exports with no remaining import.
- Leave server actions in place, even if unused: the spec keeps server behaviour as it is. List any unused one in the final report.

- [ ] **Step 1: Delete and trim** the files above.
- [ ] **Step 2: Remove `biome.json` allowlist entries** that name a deleted file.
- [ ] **Step 3: Run `pnpm i18n:scan`.** If it leaves keys with no use, leave them and say so in the final report.
- [ ] **Step 4: Run all checks.** `pnpm check && pnpm lint && pnpm type-check && pnpm check:structure && pnpm check:classes && pnpm check:locales && pnpm test:unit`. Expected: every command exits 0.
- [ ] **Step 5: Search for leftovers.** `grep -rniE "legacy (admin|poll) page|from=admin" apps/web/src apps/web/tests` from the repository root. Expected: no output.
- [ ] **Step 6: Run the full Playwright suite.** Expected: PASS.
- [ ] **Step 7: Check in a browser.** At 1280px and 375px, open the poll created dialog, the invite bar, the login page and the edit page. Save screenshots for the pull request.
- [ ] **Step 8: Commit** `🔥 Remove components only the legacy poll page used`
