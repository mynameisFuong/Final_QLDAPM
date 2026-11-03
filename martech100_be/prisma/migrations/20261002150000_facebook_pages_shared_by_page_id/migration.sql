-- A Facebook Page is now a single shared row, not one row per connecting
-- user: `facebook_pages` used to be unique on (user_id, page_id), so two
-- users connecting the same Facebook Page each got their own row, and only
-- whichever row was actually synced carried any insight data — the other
-- user saw an empty page for the same Facebook Page.
--
-- This assumes any duplicate (page_id) rows have already been resolved
-- (kept the row with data, deleted the empty duplicate) before this runs —
-- the new unique index fails to create otherwise, which is the correct,
-- safe failure mode rather than silently picking a row to keep.

-- The user_id/page_id migration already dropped this index as part of
-- dropping `user_id` (MariaDB requires it to go before the column); only
-- drop it here if it still exists, so replays from a fresh shadow DB and
-- out-of-order histories both work.
DROP INDEX IF EXISTS `facebook_pages_user_id_page_id_key` ON `facebook_pages`;

CREATE UNIQUE INDEX IF NOT EXISTS `facebook_pages_page_id_key` ON `facebook_pages`(`page_id`);
