-- Hex from a v4 UUID: 32 characters, 122 bits of randomness, and within the
-- alphanumeric alphabet the app mints with. The column stays nullable for one
-- release: the code running while this applies still inserts invites without a
-- token, so the NOT NULL constraint follows in a later migration.
UPDATE "scheduled_event_invites"
SET "token" = replace(gen_random_uuid()::text, '-', '')
WHERE "token" IS NULL;
