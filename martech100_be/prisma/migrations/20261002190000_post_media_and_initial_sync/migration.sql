-- Two additions for the initial-vs-daily sync split:
--
-- 1. `facebook_pages.initial_synced_at` marks whether a page has already had
--    its one-time full historical pull (insights + posts + videos + inbox).
--    The cron checks this instead of re-walking months of history every run.
-- 2. `page_post_insights.image_urls` / `video_url` store the post's media as
--    plain links (Facebook's own URLs — nothing is re-hosted), alongside the
--    `message` text column that already held the post's full text.

-- AlterTable
ALTER TABLE `facebook_pages`
    ADD COLUMN `initial_synced_at` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `page_post_insights`
    ADD COLUMN `image_urls` JSON NULL,
    ADD COLUMN `video_url` VARCHAR(500) NULL;
