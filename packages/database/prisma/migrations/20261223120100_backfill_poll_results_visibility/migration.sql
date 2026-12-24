-- hide_scores stays: the code running while this applies still reads and
-- writes only that column.
UPDATE "polls"
SET "results_visibility" = 'afterResponse'
WHERE "hide_scores" = true;
