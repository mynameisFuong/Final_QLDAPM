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
  INDEX `youtube_channel_analytics_daily_day_idx` (`day`),
  PRIMARY KEY (`channel_id`, `day`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `youtube_channel_analytics_daily`
  ADD CONSTRAINT `youtube_channel_analytics_daily_channel_id_fkey`
  FOREIGN KEY (`channel_id`) REFERENCES `youtube_channels`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;
