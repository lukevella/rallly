-- AlterTable
ALTER TABLE "scheduled_events" ADD COLUMN "poll_id" TEXT;

-- CreateIndex
CREATE INDEX "scheduled_events_poll_id_idx" ON "scheduled_events"("poll_id");

-- AddForeignKey
ALTER TABLE "scheduled_events" ADD CONSTRAINT "scheduled_events_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "polls"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Events point to the poll they came from, instead of a poll to its one event.
UPDATE "scheduled_events" e SET "poll_id" = p."id"
FROM "polls" p
WHERE p."scheduled_event_id" = e."id";
