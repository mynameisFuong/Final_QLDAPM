-- Record pages we cannot authenticate as, instead of dropping them.
--
-- `/me/accounts` can list a page and still hand back no `access_token` (the
-- user's role on that page does not grant one, or their user token was issued
-- without the scope that page needs). The sync used to encrypt that missing
-- value unconditionally, which threw and failed the whole connect. Such a page
-- is now stored with link_status = 'NOT_LINKED' and a NULL token, so it shows
-- in the UI as "chưa liên kết" and every sync skips it.
--
-- Purely additive: widening page_access_token to NULL discards nothing, and
-- the new column defaults existing rows to 'LINKED', which is what they are.

-- AlterTable
ALTER TABLE `facebook_pages`
    MODIFY `page_access_token` TEXT NULL,
    ADD COLUMN `link_status` ENUM('LINKED', 'NOT_LINKED') NOT NULL DEFAULT 'LINKED';
