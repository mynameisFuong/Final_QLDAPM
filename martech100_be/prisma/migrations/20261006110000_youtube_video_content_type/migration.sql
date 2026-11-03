ALTER TABLE `youtube_videos` ADD COLUMN `content_type` VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN';
CREATE INDEX `youtube_videos_available_content_type_published_at_idx` ON `youtube_videos`(`available`, `content_type`, `published_at`);
