ALTER TABLE `youtube_videos`
  ADD COLUMN `available` BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN `last_verified_at` DATETIME(3) NULL;

CREATE INDEX `youtube_videos_channel_id_available_published_at_idx`
  ON `youtube_videos`(`channel_id`, `available`, `published_at`);
DROP INDEX `youtube_videos_channel_id_published_at_idx` ON `youtube_videos`;
