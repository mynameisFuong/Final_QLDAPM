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

-- MySQL 8 and MariaDB both support prepared DDL. Guard the statement with
-- schema metadata so it also runs when the index already exists.
SET @facebook_page_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_pages'
      AND INDEX_NAME = 'facebook_pages_page_id_key'
), 'DO 0', 'CREATE UNIQUE INDEX `facebook_pages_page_id_key` ON `facebook_pages` (`page_id`)');
PREPARE facebook_page_stmt FROM @facebook_page_ddl;
EXECUTE facebook_page_stmt;
DEALLOCATE PREPARE facebook_page_stmt;

-- Keep the old index until the new constraint succeeds. In the normal
-- migration sequence, the earlier removal of user_id already removed it.
SET @facebook_page_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_pages'
      AND INDEX_NAME = 'facebook_pages_user_id_page_id_key'
), 'DROP INDEX `facebook_pages_user_id_page_id_key` ON `facebook_pages`', 'DO 0');
PREPARE facebook_page_stmt FROM @facebook_page_ddl;
EXECUTE facebook_page_stmt;
DEALLOCATE PREPARE facebook_page_stmt;
