-- Contacts and groups are private to their creator while a space isn't shared,
-- so an address and a group name can repeat across creators. Those without a
-- creator are the space's: everyone's while it is shared, and the owner's while
-- it isn't. What the members of a shared space see is kept unique by the app.

-- AlterTable
ALTER TABLE "contact_groups" ADD COLUMN "created_by_id" TEXT;

-- A space had one address book until now, so everyone in it is the space's.
UPDATE "contacts" SET "created_by_id" = NULL WHERE "created_by_id" IS NOT NULL;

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

-- Private contacts are deleted with the account.
-- DropForeignKey
ALTER TABLE "contacts" DROP CONSTRAINT "contacts_created_by_id_fkey";

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
