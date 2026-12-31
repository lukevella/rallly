-- AlterTable
ALTER TABLE "event_types" ALTER COLUMN "host_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "scheduled_events" ALTER COLUMN "user_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "sheets" ALTER COLUMN "host_id" DROP NOT NULL;
