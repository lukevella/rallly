-- polls.scheduled_event_id is no longer read or written. The column, the
-- trigger and its function are dropped in a later release, once no running code
-- names the column.
-- DropForeignKey
ALTER TABLE "polls" DROP CONSTRAINT "polls_scheduled_event_id_fkey";
