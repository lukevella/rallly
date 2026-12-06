-- AlterTable
ALTER TABLE "polls" ADD COLUMN     "display_time_zone" TEXT,
ADD COLUMN     "floating" BOOLEAN NOT NULL DEFAULT false;

UPDATE "polls" SET "floating" = true
WHERE ("time_zone" IS NULL OR "time_zone" = '')
  AND EXISTS (SELECT 1 FROM "options" o WHERE o."poll_id" = "polls"."id" AND o."duration_minutes" > 0);
