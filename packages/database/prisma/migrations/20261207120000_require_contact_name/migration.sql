-- Contacts are only added on purpose now, and always have a name. Remove the
-- ones saved automatically from invites, then require a name on the rest.

BEGIN;

-- The previous release still saves nameless invitees while this runs. One
-- landing between the steps below would fail the NOT NULL.
LOCK TABLE "contacts" IN ACCESS EXCLUSIVE MODE;

DELETE FROM "contacts" WHERE "source" = 'invite';

-- The list already showed a contact with no name by its email address.
UPDATE "contacts" SET "name" = "email" WHERE "name" IS NULL OR "name" !~ '\S';

ALTER TABLE "contacts" ALTER COLUMN "name" SET NOT NULL;

COMMIT;
