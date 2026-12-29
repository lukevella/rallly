-- DropForeignKey
ALTER TABLE "nonprofit_applications" DROP CONSTRAINT "nonprofit_applications_space_id_fkey";

-- DropForeignKey
ALTER TABLE "nonprofit_applications" DROP CONSTRAINT "nonprofit_applications_user_id_fkey";

-- DropTable
DROP TABLE "nonprofit_applications";

-- DropEnum
DROP TYPE "nonprofit_application_status";
