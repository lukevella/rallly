-- AlterTable
ALTER TABLE "scheduled_event_invites" ADD COLUMN     "token" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "scheduled_event_invites_token_key" ON "scheduled_event_invites"("token");

