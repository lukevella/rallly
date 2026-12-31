import { subject } from "@casl/ability";
import { describe, expect, it } from "vitest";
import { defineAbilityForMember } from "./ability";
import type { MemberDTO } from "./types";

const SPACE_ID = "space-1";
const OWNER_ID = "user-owner";
const ADMIN_ID = "user-admin";
const MEMBER_ID = "user-member";

function makeMember(overrides: Partial<MemberDTO>): MemberDTO {
  return {
    id: "member-row",
    name: "Test User",
    email: "test@example.com",
    userId: MEMBER_ID,
    spaceId: SPACE_ID,
    role: "member",
    isOwner: false,
    ...overrides,
  };
}

describe("defineAbilityForMember", () => {
  describe("non-owner admin", () => {
    const ability = defineAbilityForMember({
      user: { id: ADMIN_ID },
      space: { id: SPACE_ID, ownerId: OWNER_ID, role: "admin" },
    });

    const owner = makeMember({
      id: "member-owner",
      userId: OWNER_ID,
      role: "admin",
      isOwner: true,
    });

    it("cannot remove the space owner", () => {
      expect(ability.can("delete", subject("SpaceMember", owner))).toBe(false);
    });

    it("cannot change the space owner's role", () => {
      expect(ability.can("update", subject("SpaceMember", owner))).toBe(false);
    });

    it("cannot remove themselves", () => {
      const self = makeMember({
        id: "member-admin",
        userId: ADMIN_ID,
        role: "admin",
      });
      expect(ability.can("delete", subject("SpaceMember", self))).toBe(false);
      expect(ability.can("update", subject("SpaceMember", self))).toBe(false);
    });

    // Only content they can open: their own, and what nobody is assigned to
    describe.each([
      { shared: false, others: false },
      { shared: true, others: true },
    ])("with shared: $shared", ({ shared, others }) => {
      const admin = defineAbilityForMember({
        user: { id: ADMIN_ID },
        space: { id: SPACE_ID, ownerId: OWNER_ID, role: "admin", shared },
      });

      it.each([
        { ownerId: null, allowed: true },
        { ownerId: ADMIN_ID, allowed: true },
        { ownerId: MEMBER_ID, allowed: others },
      ])("assigning content of $ownerId is $allowed", ({
        ownerId,
        allowed,
      }) => {
        for (const [spaceId, expected] of [
          [SPACE_ID, allowed],
          ["space-2", false],
        ] as const) {
          const content = { spaceId, userId: ownerId };
          expect(admin.can("assign", subject("Poll", { ...content }))).toBe(
            expected,
          );
          expect(
            admin.can("assign", subject("ScheduledEvent", { ...content })),
          ).toBe(expected);
          expect(
            admin.can(
              "assign",
              subject("EventType", { spaceId, hostId: ownerId }),
            ),
          ).toBe(expected);
        }
      });

      it("can cancel someone's event only while nobody is assigned", () => {
        for (const [userId, expected] of [
          [null, true],
          [MEMBER_ID, false],
        ] as const) {
          expect(
            admin.can(
              "cancel",
              subject("ScheduledEvent", { spaceId: SPACE_ID, userId }),
            ),
          ).toBe(expected);
        }
      });
    });

    it("cannot act on members of another space", () => {
      const otherSpaceMember = makeMember({
        id: "member-other",
        spaceId: "space-2",
      });
      expect(
        ability.can("delete", subject("SpaceMember", otherSpaceMember)),
      ).toBe(false);
      expect(
        ability.can("update", subject("SpaceMember", otherSpaceMember)),
      ).toBe(false);
    });

    it("can remove and update a regular member", () => {
      const regularMember = makeMember({});
      expect(ability.can("delete", subject("SpaceMember", regularMember))).toBe(
        true,
      );
      expect(ability.can("update", subject("SpaceMember", regularMember))).toBe(
        true,
      );
    });
  });

  describe("owner admin", () => {
    const ability = defineAbilityForMember({
      user: { id: OWNER_ID },
      space: { id: SPACE_ID, ownerId: OWNER_ID, role: "admin" },
    });

    it("can remove and update other admins", () => {
      const otherAdmin = makeMember({
        id: "member-admin",
        userId: ADMIN_ID,
        role: "admin",
      });
      expect(ability.can("delete", subject("SpaceMember", otherAdmin))).toBe(
        true,
      );
      expect(ability.can("update", subject("SpaceMember", otherAdmin))).toBe(
        true,
      );
    });
  });

  describe("canceling a scheduled event", () => {
    const event = { spaceId: SPACE_ID, userId: MEMBER_ID };

    it.each([
      { name: "owner", userId: OWNER_ID, role: "admin" as const },
      { name: "admin", userId: ADMIN_ID, role: "admin" as const },
      { name: "member", userId: "user-other", role: "member" as const },
    ])("denies the $name when someone else created it", ({ userId, role }) => {
      const ability = defineAbilityForMember({
        user: { id: userId },
        space: { id: SPACE_ID, ownerId: OWNER_ID, role },
      });
      expect(
        ability.can("cancel", subject("ScheduledEvent", { ...event })),
      ).toBe(false);
    });

    it("allows its creator", () => {
      const ability = defineAbilityForMember({
        user: { id: MEMBER_ID },
        space: { id: SPACE_ID, ownerId: OWNER_ID, role: "member" },
      });
      expect(
        ability.can("cancel", subject("ScheduledEvent", { ...event })),
      ).toBe(true);
    });
  });

  it("does not let a member assign a poll, not even their own", () => {
    const ability = defineAbilityForMember({
      user: { id: MEMBER_ID },
      space: {
        id: SPACE_ID,
        ownerId: OWNER_ID,
        role: "member",
        shared: true,
      },
    });
    for (const userId of [null, MEMBER_ID]) {
      expect(
        ability.can("assign", subject("Poll", { spaceId: SPACE_ID, userId })),
      ).toBe(false);
    }
  });
});
