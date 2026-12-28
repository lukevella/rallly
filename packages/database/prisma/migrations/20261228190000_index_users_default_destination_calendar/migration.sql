-- Must stay the only statement in this file: CONCURRENTLY can't run in a
-- transaction, and Postgres wraps a multi-statement migration in one.
CREATE INDEX CONCURRENTLY "users_default_destination_calendar_id_idx" ON "users"("default_destination_calendar_id");
