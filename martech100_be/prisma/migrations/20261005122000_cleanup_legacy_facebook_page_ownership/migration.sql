-- PHASE 3 controlled cleanup.
--
-- Preconditions (validated separately before this migration is run):
--   * every legacy facebook_pages.(id, user_id) ownership pair is present in
--     facebook_page_user_links.(page_id, user_id);
--   * facebook_page_user_links contains no orphan or duplicate pair;
--   * facebook_pages.page_id is globally unique;
--   * current application code does not read or write facebook_pages.user_id.
--
-- MariaDB DDL may implicitly commit. Run this migration only through the
-- approved controlled-repair procedure (backup, preflight, DDL, postflight).
-- The guards make a retry safe if one statement completed before an
-- interruption. This migration does not alter token columns or token data.

ALTER TABLE `facebook_pages`
  DROP INDEX IF EXISTS `facebook_pages_user_id_page_id_key`;

ALTER TABLE `facebook_pages`
  DROP COLUMN IF EXISTS `user_id`;
