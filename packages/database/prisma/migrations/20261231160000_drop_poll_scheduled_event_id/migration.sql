-- Events link to their poll through scheduled_events.poll_id. No running code
-- names polls.scheduled_event_id any more, so the column goes, with the trigger
-- that copied it to the event.
DROP TRIGGER "trg_link_scheduled_event_to_poll" ON "polls";

DROP FUNCTION "link_scheduled_event_to_poll"();

-- AlterTable
ALTER TABLE "polls" DROP COLUMN "scheduled_event_id";
