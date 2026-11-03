CREATE TABLE `youtube_channels` (
  `id` VARCHAR(64) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `description` TEXT NULL,
  `thumbnail_url` TEXT NULL,
  `handle` VARCHAR(191) NULL,
  `uploads_playlist_id` VARCHAR(64) NULL,
  `subscriber_count` BIGINT NULL,
  `view_count` BIGINT NULL,
  `video_count` BIGINT NULL,
  `backfill_page_token` VARCHAR(512) NULL,
  `backfill_complete` BOOLEAN NOT NULL DEFAULT false,
  `last_synced_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `youtube_videos` (
  `id` VARCHAR(32) NOT NULL,
  `channel_id` VARCHAR(64) NOT NULL,
  `title` VARCHAR(500) NOT NULL,
  `thumbnail_url` TEXT NULL,
  `published_at` DATETIME(3) NULL,
  `duration` VARCHAR(32) NULL,
  `view_count` BIGINT NULL,
  `like_count` BIGINT NULL,
  `comment_count` BIGINT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  INDEX `youtube_videos_channel_id_published_at_idx` (`channel_id`, `published_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `youtube_connections` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `channel_id` VARCHAR(64) NOT NULL,
  `refresh_token_encrypted` TEXT NOT NULL,
  `scopes` TEXT NOT NULL,
  `expires_at` DATETIME(3) NULL,
  `revoked_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `youtube_connections_user_id_channel_id_key` (`user_id`, `channel_id`),
  INDEX `youtube_connections_channel_id_idx` (`channel_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `youtube_videos` ADD CONSTRAINT `youtube_videos_channel_id_fkey`
  FOREIGN KEY (`channel_id`) REFERENCES `youtube_channels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `youtube_connections` ADD CONSTRAINT `youtube_connections_user_id_fkey`
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `youtube_connections` ADD CONSTRAINT `youtube_connections_channel_id_fkey`
  FOREIGN KEY (`channel_id`) REFERENCES `youtube_channels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
