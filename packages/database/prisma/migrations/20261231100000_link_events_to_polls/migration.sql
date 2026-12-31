-- AlterTable
ALTER TABLE "scheduled_events" ADD COLUMN "poll_id" TEXT;

-- CreateIndex
CREATE INDEX "scheduled_events_poll_id_idx" ON "scheduled_events"("poll_id");

-- AddForeignKey
ALTER TABLE "scheduled_events" ADD CONSTRAINT "scheduled_events_poll_id_fkey" FOREIGN KEY ("poll_id") REFERENCES "polls"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The previous version keeps running until the deploy finishes, and links an
-- event only through polls.scheduled_event_id. Copy that link to the event, so
-- that no event is missed after the backfill below. Goes with
-- polls.scheduled_event_id.
CREATE FUNCTION link_scheduled_event_to_poll()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE "scheduled_events" SET "poll_id" = NEW."id"
  WHERE "id" = NEW."scheduled_event_id" AND "poll_id" IS NULL;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_link_scheduled_event_to_poll
AFTER INSERT OR UPDATE OF "scheduled_event_id" ON "polls"
FOR EACH ROW WHEN (NEW."scheduled_event_id" IS NOT NULL)
EXECUTE FUNCTION link_scheduled_event_to_poll();

-- Events point to the poll they came from, instead of a poll to its one event.
UPDATE "scheduled_events" e SET "poll_id" = p."id"
FROM "polls" p
WHERE p."scheduled_event_id" = e."id";
