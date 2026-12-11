CREATE TABLE "waitlist_entries" (
    "id" BIGSERIAL NOT NULL,
    "participant_id" TEXT NOT NULL,
    "option_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "waitlist_entries_participant_id_option_id_key" ON "waitlist_entries"("participant_id", "option_id");
CREATE INDEX "waitlist_entries_option_id_id_idx" ON "waitlist_entries"("option_id", "id");
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "options"("id") ON DELETE CASCADE ON UPDATE CASCADE;
