-- The address a guest gives when creating a poll, so whoever logs in with it
-- can add the poll to their account later.
ALTER TABLE "polls" ADD COLUMN "recovery_email" TEXT;
