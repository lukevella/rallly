-- Content left behind by members who are no longer in the space: nobody there
-- could manage it. It is now unassigned, as when a member leaves today. Content
-- outside a space is not touched.
UPDATE "polls" p SET "user_id" = NULL
WHERE p."space_id" IS NOT NULL AND p."user_id" IS NOT NULL AND NOT p."deleted"
  AND NOT EXISTS (
    SELECT 1 FROM "space_members" m
    WHERE m."space_id" = p."space_id" AND m."user_id" = p."user_id"
  );

UPDATE "scheduled_events" e SET "user_id" = NULL
WHERE e."user_id" IS NOT NULL AND e."deleted_at" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "space_members" m
    WHERE m."space_id" = e."space_id" AND m."user_id" = e."user_id"
  );

UPDATE "event_types" t SET "host_id" = NULL
WHERE t."host_id" IS NOT NULL AND NOT t."deleted"
  AND NOT EXISTS (
    SELECT 1 FROM "space_members" m
    WHERE m."space_id" = t."space_id" AND m."user_id" = t."host_id"
  );

UPDATE "sheets" s SET "host_id" = NULL
WHERE s."host_id" IS NOT NULL AND NOT s."deleted"
  AND NOT EXISTS (
    SELECT 1 FROM "space_members" m
    WHERE m."space_id" = s."space_id" AND m."user_id" = s."host_id"
  );
