import { INVITEE_NAME_MAX_LENGTH } from "@/features/poll/invite/constants";
import { inviteeEmailSchema } from "@/features/poll/invite/schema";
import type {
  InviteSuggestion,
  PollInvitee,
} from "@/features/poll/invite/types";
import { parsePeopleCsv } from "@/lib/csv";

export function toInviteeName(value: string | undefined) {
  return value?.trim().slice(0, INVITEE_NAME_MAX_LENGTH).trim() || null;
}

/**
 * The people in text a host typed or pasted: addresses separated by commas,
 * semicolons or whitespace, and the "Name <address>" form mail apps copy.
 * Whatever isn't an address comes back in `invalid`, to be corrected.
 */
export function parseInviteeText(text: string) {
  const invitees: PollInvitee[] = [];
  const invalid: string[] = [];
  const add = (value: string, name: string | null) => {
    const email = inviteeEmailSchema.safeParse(value);
    if (email.success) {
      invitees.push({ email: email.data, name });
    } else {
      invalid.push(value);
    }
  };

  // A named address, or a run of text up to the next separator.
  const entries = text.matchAll(
    /(?:"([^"]*)"|([^<>,;"\r\n\t]*))\s*<([^<>]*)>|[^\s,;]+/g,
  );
  for (const [entry, quotedName, name, address] of entries) {
    if (address === undefined) {
      add(entry, null);
      continue;
    }
    // Quotes mark all of it as the name, even when it reads as an address.
    if (quotedName !== undefined) {
      const isOwnAddress =
        quotedName.trim().toLowerCase() === address.trim().toLowerCase();
      add(address, isOwnAddress ? null : toInviteeName(quotedName));
      continue;
    }
    // Addresses separated by spaces can precede a name: "a@b.co Sam <c@d.co>".
    const words = (name ?? "").split(/\s+/).filter(Boolean);
    const nameWords = words.filter((word) => {
      const isAddress = inviteeEmailSchema.safeParse(word).success;
      if (isAddress && word.toLowerCase() !== address.trim().toLowerCase()) {
        add(word, null);
      }
      return !isAddress;
    });
    add(address, toInviteeName(nameWords.join(" ")));
  }
  return { invitees, invalid };
}

/**
 * Valid addresses, normalized, most recently seen first. Participants type
 * theirs in any case, and older responses hold some that aren't addresses.
 */
export function rankEmails(entries: { email: string; lastSeenAt: Date }[]) {
  const emails = entries
    .toSorted((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
    .flatMap(({ email }) => inviteeEmailSchema.safeParse(email).data ?? []);
  return [...new Set(emails)];
}

/**
 * One entry per address, in the order given. A contact goes by the name they
 * were saved under. `invites` and `participants` are newest first: the latest
 * name a host gave wins, then the latest one on a response.
 */
export function toInviteSuggestions({
  emails,
  contacts,
  invites,
  participants,
}: {
  emails: string[];
  contacts: { email: string; name: string }[];
  invites: {
    email: string;
    name: string | null;
    participant: { name: string } | null;
  }[];
  participants: { email: string | null; name: string }[];
}): InviteSuggestion[] {
  const contactsByEmail = new Map(
    contacts.map((contact) => [contact.email.toLowerCase(), contact]),
  );
  const invitesByEmail = Map.groupBy(invites, ({ email }) =>
    email.toLowerCase(),
  );
  const participantsByEmail = Map.groupBy(participants, ({ email }) =>
    email?.toLowerCase(),
  );
  return emails.map((email) => {
    const contact = contactsByEmail.get(email);
    if (contact) {
      return { email, name: toInviteeName(contact.name), source: "contact" };
    }
    const own = invitesByEmail.get(email) ?? [];
    const name =
      own.find((invite) => invite.name)?.name ??
      participantsByEmail.get(email)?.[0]?.name ??
      own.find((invite) => invite.participant)?.participant?.name;
    return {
      email,
      name: toInviteeName(name),
      source: own.length > 0 ? "past_invitee" : "past_participant",
    };
  });
}

/**
 * The people in a CSV file, one per row. Addresses are normalized but not all
 * are valid: the host sees the bad ones rather than losing them silently.
 */
export function parseInviteesCsv(text: string): PollInvitee[] {
  return parsePeopleCsv(text, {
    isEmail: (value) => inviteeEmailSchema.safeParse(value).success,
  }).flatMap(({ email, name }) =>
    email ? [{ email: email.toLowerCase(), name: toInviteeName(name) }] : [],
  );
}
