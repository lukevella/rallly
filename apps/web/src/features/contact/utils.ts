/**
 * Contacts are shared with everyone in the space, and some are created
 * automatically from invites and responses. In a space where members work
 * independently that would show each member who the others schedule with,
 * so contacts are only offered where members already see each other's
 * content, or where there is only one member.
 */
export function canUseContacts(space: {
  shared: boolean;
  memberCount: number;
}) {
  return space.shared || space.memberCount <= 1;
}
