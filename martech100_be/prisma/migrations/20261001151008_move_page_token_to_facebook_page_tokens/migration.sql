-- A Page access token can no longer live on `facebook_pages` itself: several
-- accounts can manage the same Page, each with their own token from
-- Facebook, so one row would mean one user's token silently overwrites
-- another's. Move it into a new table keyed on (page_id, user_id) instead.

-- CreateTable
CREATE TABLE `facebook_page_tokens` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `page_access_token` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `facebook_page_tokens_page_id_user_id_key`(`page_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `facebook_page_tokens` ADD CONSTRAINT `facebook_page_tokens_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `facebook_page_tokens` ADD CONSTRAINT `facebook_page_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: existing page tokens had no recorded owner (`facebook_pages.user_id`
-- was already dropped by a prior migration), so there is no real "who
-- connected this" left to recover. Attribute every existing token to
-- whichever connected account was synced most recently — the closest honest
-- guess at who actually produced the tokens currently stored. A wrong guess
-- self-heals the next time that Page's real owner reconnects or hits
-- "reload token" (both upsert on page_id + user_id). Does nothing on a fresh
-- database with no facebook_tokens rows yet.
INSERT INTO `facebook_page_tokens` (`id`, `page_id`, `user_id`, `page_access_token`, `created_at`, `updated_at`)
SELECT UUID(), fp.id, latest.user_id, fp.page_access_token, fp.created_at, fp.updated_at
FROM `facebook_pages` fp
CROSS JOIN (SELECT user_id FROM `facebook_tokens` ORDER BY updated_at DESC LIMIT 1) latest
WHERE fp.page_access_token IS NOT NULL;

-- AlterTable
ALTER TABLE `facebook_pages` DROP COLUMN `page_access_token`;
