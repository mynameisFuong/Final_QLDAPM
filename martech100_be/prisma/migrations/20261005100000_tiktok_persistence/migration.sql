-- Additive TikTok persistence; existing users and Facebook data are preserved.
-- CreateTable
CREATE TABLE `tiktok_accounts` (
    `id` VARCHAR(36) NOT NULL,
    `open_id` VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
    `union_id` VARCHAR(128) COLLATE utf8mb4_bin NULL,
    `display_name` VARCHAR(255) NOT NULL,
    `avatar_url` TEXT NULL,
    `access_token` TEXT NOT NULL,
    `refresh_token` TEXT NOT NULL,
    `access_expires_at` DATETIME(3) NOT NULL,
    `refresh_expires_at` DATETIME(3) NOT NULL,
    `scopes` JSON NOT NULL,
    `follower_count` BIGINT NULL,
    `following_count` BIGINT NULL,
    `likes_count` BIGINT NULL,
    `video_count` BIGINT NULL,
    `connected_by_id` VARCHAR(36) NULL,
    `connected_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `last_synced_at` DATETIME(3) NULL,
    `last_sync_status` VARCHAR(16) NOT NULL DEFAULT 'NEVER',
    `last_sync_error` VARCHAR(500) NULL,
    `sync_truncated` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `tiktok_accounts_open_id_key`(`open_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tiktok_videos` (
    `id` VARCHAR(36) NOT NULL,
    `account_id` VARCHAR(36) NOT NULL,
    `video_id` VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
    `title` TEXT NULL,
    `description` TEXT NULL,
    `share_url` TEXT NULL,
    `cover_image_url` TEXT NULL,
    `embed_link` TEXT NULL,
    `published_at` DATETIME(3) NULL,
    `duration` INTEGER NULL,
    `height` INTEGER NULL,
    `width` INTEGER NULL,
    `is_aigc` BOOLEAN NULL,
    `views` BIGINT NULL,
    `likes` BIGINT NULL,
    `comments` BIGINT NULL,
    `shares` BIGINT NULL,
    `synced_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tiktok_videos_account_id_published_at_idx`(`account_id`, `published_at`),
    UNIQUE INDEX `tiktok_videos_account_id_video_id_key`(`account_id`, `video_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tiktok_follower_snapshots` (
    `id` VARCHAR(36) NOT NULL,
    `account_id` VARCHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `follower_count` BIGINT NOT NULL,
    `captured_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tiktok_follower_snapshots_account_id_date_key`(`account_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tiktok_oauth_states` (
    `state_hash` VARCHAR(64) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `tiktok_oauth_states_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`state_hash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tiktok_accounts` ADD CONSTRAINT `tiktok_accounts_connected_by_id_fkey` FOREIGN KEY (`connected_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tiktok_videos` ADD CONSTRAINT `tiktok_videos_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `tiktok_accounts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tiktok_follower_snapshots` ADD CONSTRAINT `tiktok_follower_snapshots_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `tiktok_accounts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tiktok_oauth_states` ADD CONSTRAINT `tiktok_oauth_states_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
