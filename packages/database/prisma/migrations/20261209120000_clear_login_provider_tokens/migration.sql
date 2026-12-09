-- Login provider access and refresh tokens are no longer stored, and the app
-- never read them. Clear the ones written before that change.
UPDATE "accounts"
SET "access_token" = NULL, "refresh_token" = NULL
WHERE "access_token" IS NOT NULL OR "refresh_token" IS NOT NULL;
