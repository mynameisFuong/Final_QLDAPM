-- OPTIONAL SECOND PHASE, REVIEW ONLY, NOT EXECUTED.
-- Not needed to unblock Zalo. Separate approval/backup/schema verification.
-- Expected starting state: all listed columns/tables/indexes absent;
-- TikTok token/expiry columns currently NOT NULL. Stop Backend first.
-- No --force, no automatic retries, no migration ledger changes.
-- DDL implicitly commits. Re-inspect after any error instead of rerunning.
USE `martech100_zalo_e2e`;
SET SESSION lock_wait_timeout = 5;
SET SESSION innodb_lock_wait_timeout = 5;

SET @martech_guard_sql = IF(
  DATABASE() = 'martech100_zalo_e2e' AND VERSION() LIKE '10.5.%MariaDB%'
  AND (SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND (
      (TABLE_NAME = 'tiktok_accounts' AND COLUMN_NAME IN
        ('connection_type', 'public_username', 'public_channel_url'))
      OR (TABLE_NAME = 'tiktok_videos' AND COLUMN_NAME IN
        ('play_url', 'music_url', 'music_title', 'music_author', 'content_type', 'source_type', 'image_urls'))
      OR (TABLE_NAME = 'youtube_videos' AND COLUMN_NAME = 'dislike_count'))) = 0
  AND (SELECT COUNT(*) FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN
      ('tiktok_crawler_credentials', 'youtube_channel_analytics_daily')) = 0
  AND (SELECT COUNT(*) FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND ENGINE = 'InnoDB' AND TABLE_NAME IN
      ('tiktok_accounts', 'tiktok_videos', 'youtube_channels', 'youtube_videos')) = 4,
  'SELECT ''PASS: expected starting optional module schema'' AS repair_guard',
  'SELECT * FROM information_schema.MARTECH_STOP_OPTIONAL_PHASE_SCHEMA_MISMATCH'
);
PREPARE martech_repair_guard FROM @martech_guard_sql;
EXECUTE martech_repair_guard;
DEALLOCATE PREPARE martech_repair_guard;

ALTER TABLE `tiktok_accounts`
  ADD COLUMN `connection_type` ENUM('OAUTH', 'PUBLIC_CRAWL') NOT NULL DEFAULT 'OAUTH',
  ADD COLUMN `public_username` VARCHAR(64) NULL,
  ADD COLUMN `public_channel_url` TEXT NULL,
  MODIFY COLUMN `access_token` TEXT NULL,
  MODIFY COLUMN `refresh_token` TEXT NULL,
  MODIFY COLUMN `access_expires_at` DATETIME(3) NULL,
  MODIFY COLUMN `refresh_expires_at` DATETIME(3) NULL,
  ADD INDEX `tiktok_accounts_connection_type_public_username_idx`
    (`connection_type`, `public_username`);

ALTER TABLE `tiktok_videos`
  ADD COLUMN `play_url` TEXT NULL,
  ADD COLUMN `music_url` TEXT NULL,
  ADD COLUMN `music_title` VARCHAR(500) NULL,
  ADD COLUMN `music_author` VARCHAR(255) NULL,
  ADD COLUMN `content_type` VARCHAR(16) NOT NULL DEFAULT 'VIDEO',
  ADD COLUMN `source_type` VARCHAR(16) NOT NULL DEFAULT 'POST',
  ADD COLUMN `image_urls` JSON NULL,
  ADD INDEX `tiktok_videos_account_id_source_type_published_at_idx`
    (`account_id`, `source_type`, `published_at`);

ALTER TABLE `youtube_videos` ADD COLUMN `dislike_count` BIGINT NULL;

CREATE TABLE `tiktok_crawler_credentials` (
  `id` VARCHAR(32) NOT NULL,
  `token_encrypted` TEXT NOT NULL,
  `token_suffix` VARCHAR(8) NOT NULL,
  `updated_by_id` VARCHAR(36) NULL,
  `last_failed_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `youtube_channel_analytics_daily` (
  `channel_id` VARCHAR(64) NOT NULL,
  `day` DATE NOT NULL,
  `views` BIGINT NULL,
  `estimated_minutes_watched` DOUBLE NULL,
  `average_view_duration` DOUBLE NULL,
  `subscribers_gained` BIGINT NULL,
  `subscribers_lost` BIGINT NULL,
  `likes` BIGINT NULL,
  `dislikes` BIGINT NULL,
  `comments` BIGINT NULL,
  `shares` BIGINT NULL,
  `views_synced_at` DATETIME(3) NULL,
  `details_synced_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`channel_id`, `day`),
  INDEX `youtube_channel_analytics_daily_day_idx` (`day`),
  CONSTRAINT `youtube_channel_analytics_daily_channel_id_fkey`
    FOREIGN KEY (`channel_id`) REFERENCES `youtube_channels` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
