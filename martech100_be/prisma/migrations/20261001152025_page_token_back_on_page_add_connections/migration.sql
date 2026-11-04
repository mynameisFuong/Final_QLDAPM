-- Reverts the per-user token split: the Page access token goes back onto
-- `facebook_pages` as a single shared value (any valid token works for Graph
-- API calls regardless of which admin it came from). What's actually worth
-- keeping per-user is which accounts have linked which Pages — that stays,
-- as a plain tracking table with no token in it.

-- AlterTable: bring the token column back
ALTER TABLE `facebook_pages` ADD COLUMN `page_access_token` TEXT NULL;

-- Backfill from facebook_page_tokens: one token per page, picking the most
-- recently updated row when a page has more than one connecting user.
UPDATE `facebook_pages` fp
SET fp.page_access_token = (
  SELECT fpt.page_access_token
  FROM `facebook_page_tokens` fpt
  WHERE fpt.page_id = fp.id
  ORDER BY fpt.updated_at DESC
  LIMIT 1
);

-- Drop the token column from the per-user table, then rename it to what it
-- actually is now: a page/user link record, not a token store.
ALTER TABLE `facebook_page_tokens` DROP COLUMN `page_access_token`;
-- `facebook_page_connections` is reserved by the permission-aware OAuth
-- model introduced on the feature branch. Keep this legacy Page/user audit
-- relation in its own table so both models can coexist.
RENAME TABLE `facebook_page_tokens` TO `facebook_page_user_links`;
