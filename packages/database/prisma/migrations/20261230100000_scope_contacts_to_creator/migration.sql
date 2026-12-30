-- Contacts and groups are private to their creator while a space isn't shared,
-- so an address and a group name can repeat across creators. What the members
-- of a shared space see as one list is kept unique by the app.

-- AlterTable
ALTER TABLE "contact_groups" ADD COLUMN "created_by_id" TEXT;

-- Nobody recorded who created a group, so they start as the space owner's.
UPDATE "contact_groups"
SET "created_by_id" = "spaces"."owner_id"
FROM "spaces"
WHERE "spaces"."id" = "contact_groups"."space_id";

-- A contact without a creator, or whose creator has left the space, is the
-- space owner's too. No address repeats in a space yet, so none can clash.
UPDATE "contacts"
SET "created_by_id" = "spaces"."owner_id"
FROM "spaces"
WHERE "spaces"."id" = "contacts"."space_id"
  AND NOT EXISTS (
    SELECT 1 FROM "space_members"
    WHERE "space_members"."space_id" = "contacts"."space_id"
      AND "space_members"."user_id" = "contacts"."created_by_id"
  );

-- In a space that isn't shared, a group only has contacts of the member it
-- belongs to. Every group is the owner's here, so the contacts in one are too.
UPDATE "contacts"
SET "created_by_id" = "spaces"."owner_id"
FROM "spaces"
WHERE "spaces"."id" = "contacts"."space_id"
  AND NOT "spaces"."shared"
  AND EXISTS (
    SELECT 1 FROM "contact_group_members"
    WHERE "contact_group_members"."contact_id" = "contacts"."id"
  );

-- DropIndex
DROP INDEX "contact_groups_space_id_name_key";

-- DropIndex
DROP INDEX "contacts_space_id_email_key";

-- CreateIndex
CREATE INDEX "contact_groups_created_by_id_idx" ON "contact_groups"("created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "contact_groups_space_id_name_created_by_id_key" ON "contact_groups"("space_id", "name", "created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_space_id_email_created_by_id_key" ON "contacts"("space_id", "email", "created_by_id");

-- AddForeignKey
ALTER TABLE "contact_groups" ADD CONSTRAINT "contact_groups_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Contacts are deleted with the account, like the polls it created.
-- DropForeignKey
ALTER TABLE "contacts" DROP CONSTRAINT "contacts_created_by_id_fkey";

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
