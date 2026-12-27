-- CreateEnum
CREATE TYPE "calendar_entry_status" AS ENUM ('pending', 'created', 'failed', 'removing', 'removed', 'remove_failed');

-- AlterTable
ALTER TABLE "scheduled_event_invites" ADD COLUMN     "on_guest_list" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "calendar_entries" (
    "id" TEXT NOT NULL,
    "scheduled_event_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_account_id" TEXT NOT NULL,
    "provider_calendar_id" TEXT NOT NULL,
    "provider_event_id" TEXT NOT NULL,
    "url" TEXT,
    "status" "calendar_entry_status" NOT NULL DEFAULT 'pending',
    "failure_reason" TEXT,
    "notify_guests" BOOLEAN NOT NULL DEFAULT true,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3),
    "claimed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calendar_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "calendar_entries_scheduled_event_id_key" ON "calendar_entries"("scheduled_event_id");

-- CreateIndex
CREATE INDEX "calendar_entries_user_id_idx" ON "calendar_entries"("user_id");

-- CreateIndex
CREATE INDEX "calendar_entries_status_next_attempt_at_idx" ON "calendar_entries"("status", "next_attempt_at");

-- AddForeignKey
ALTER TABLE "calendar_entries" ADD CONSTRAINT "calendar_entries_scheduled_event_id_fkey" FOREIGN KEY ("scheduled_event_id") REFERENCES "scheduled_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_entries" ADD CONSTRAINT "calendar_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
