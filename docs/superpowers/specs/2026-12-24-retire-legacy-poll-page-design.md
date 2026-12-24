# Retire the legacy poll page

Status: waiting for approval

## Intent

Remove the guest admin page at `/poll/[urlId]`. Guests log in or create an
account to manage a poll. `/polls/[pollId]` becomes the only page to manage a
poll.

## Goals

- One poll management page to maintain.
- A guest who presses "Log in to manage" knows why, and knows the poll is kept.
- Old links and bookmarks still work.

## Non-goals

- Guests can still create and share a poll without an account.
- The invite page's recovery link and claim flow do not change.
- The edit page does not move to a new URL.
- The server actions keep their current access rule. This change removes the
  guest UI, not the guest's ownership of the poll.

## Failure conditions

- A guest loses a poll when they log in.
- A visitor who did not create the poll sees login text that says it is theirs.

## Approaches

| Approach | Trade-off |
| -- | -- |
| **Login with context (chosen by Luke)** | Needs a small addition to the login page. Guests know why they must log in. |
| Plain login | Least work. Guests reach a login form with no explanation. |
| Read-only guest page | Guests can still see responses. A second page stays in the code. |

## Design

### `/poll/[urlId]`

The route only redirects:

| Visitor | Goes to |
| -- | -- |
| Guest who created the poll | `/login?redirectTo=/polls/[id]` |
| Account that can manage the poll | `/polls/[id]` |
| Anyone else | `/invite/[id]`, as today |
| Poll does not exist | 404, as today |

An account whose poll is in no space also goes to `/polls/[id]`. `PollSpaceGate`
there already moves the poll into the active space.

### Links for guests

- Poll created dialog: "Manage" becomes "Log in to manage".
- Invite page bar: "Manage" becomes "Log in to manage", and the text becomes
  "You created this poll". Members see no change.
- Both link straight to `/login?redirectTo=/polls/[id]`. A prefetched link to
  `/polls/[id]` could cache the redirect to login, a problem already noted in
  `create-poll.tsx`.

### Login page

The login page shows this text in place of its usual description:

> Log in or create an account to manage **Team lunch**. Your poll will be added
> to your account.

- It shows only if `redirectTo` is a `/polls/[id]` path and the current guest
  session owns that poll. Everyone else sees the usual login page. The poll
  title is therefore never shown to a visitor who did not create the poll.
- When registration is off, the text does not offer to create an account.

### Recovery email dialog

The current text says "Guest polls are managed from this browser", which will be
false. New text:

> To manage your poll, log in with this email. You can do this from any device.

### Edit page

`/poll/[urlId]/edit` stays and requires an account. Guests go to login and then
return to the edit page. Save and Cancel always return to `/polls/[id]`, so the
`?from=admin` parameter goes.

### Removal

Delete the components that only the legacy page uses, including the guest alert,
the legacy voting table, the comments sheet and the attribution popover. Confirm
that each has no other use before its removal.

## Cost

From the day of the deploy, a guest who does not log in cannot edit, close or
delete a poll, or see responses that the poll hides. This includes existing
guest polls. A guest poll with no recovery email can only be moved to an account
from the browser that created it, as today.

## Tests

- A guest creates a poll, presses "Log in to manage", registers, and reaches the
  poll on `/polls/[id]`. The same for an existing account.
- The login page names the poll for its guest creator, and not for others.
- `/poll/[id]` redirects each visitor in the table above.
- A guest who opens the edit page goes to login.
- Tests that use the legacy page move to the poll page, or go if they only cover
  removed features.

## Left to the builder

- Where the login page reads the poll title, within the loader rules.
- The order of the component removals.
