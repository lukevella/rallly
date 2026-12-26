-- Second pass of 20261216160100: catches invites that the previous release
-- inserted without a token while that migration was applying. Every writer now
-- mints a token, so no new nulls can appear after this.
UPDATE "scheduled_event_invites"
SET "token" = replace(gen_random_uuid()::text, '-', '')
WHERE "token" IS NULL;
