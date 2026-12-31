-- Must stay the only statement in this file: CONCURRENTLY can't run in a
-- transaction, and Postgres wraps a multi-statement migration in one.
CREATE INDEX CONCURRENTLY "polls_scheduled_event_id_idx" ON "polls"("scheduled_event_id");
