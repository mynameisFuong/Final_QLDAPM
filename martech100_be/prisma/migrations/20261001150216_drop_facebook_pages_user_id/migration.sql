-- A Facebook Page is not owned by a single connecting account: several
-- users can manage the same Page, and `user_id` only ever tracked whoever
-- last synced it (see the shared-by-page_id migration). That made it
-- actively misleading once code started treating it as an owner (e.g. CRM
-- customer access), so drop it outright.
ALTER TABLE `facebook_pages` DROP FOREIGN KEY `facebook_pages_user_id_fkey`;
-- MariaDB (unlike MySQL) refuses to DROP COLUMN on the leading column of a
-- composite index with error 1072; drop the index explicitly first.
ALTER TABLE `facebook_pages` DROP INDEX `facebook_pages_user_id_page_id_key`;
ALTER TABLE `facebook_pages` DROP COLUMN `user_id`;
