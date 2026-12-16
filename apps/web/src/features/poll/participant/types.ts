import type { ContactGroupDTO } from "@/features/contact/group/types";

/** What a poll's host needs to sort its participants into contact groups. */
export type ParticipantContactGroups = {
  /** Every group in the space. */
  groups: ContactGroupDTO[];
  /**
   * The groups each participant is in. Those without a usable email address
   * are left out.
   */
  groupIdsByParticipant: Record<string, string[]>;
};
