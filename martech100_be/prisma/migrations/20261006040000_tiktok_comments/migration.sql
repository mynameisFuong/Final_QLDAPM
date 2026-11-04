-- Store imported comment details under their owning account and video.
-- Display API's video comment counter remains separate from imported rows.
CREATE TABLE `tiktok_comments` (
    `id` VARCHAR(36) NOT NULL,
    `account_id` VARCHAR(36) NOT NULL,
    `video_id` VARCHAR(36) NOT NULL,
    `provider_comment_id` VARCHAR(128) NOT NULL,
    `parent_comment_id` VARCHAR(128) NULL,
    `text` TEXT NOT NULL,
    `author_username` VARCHAR(255) NULL,
    `author_display_name` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NULL,
    `like_count` BIGINT NULL,
    `reply_count` BIGINT NULL,
    `status` VARCHAR(32) NULL,
    `imported_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `tiktok_comments_video_id_provider_comment_id_key`(`video_id`, `provider_comment_id`),
    INDEX `tiktok_comments_account_id_created_at_idx`(`account_id`, `created_at`),
    INDEX `tiktok_comments_video_id_created_at_idx`(`video_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tiktok_comments` ADD CONSTRAINT `tiktok_comments_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `tiktok_accounts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `tiktok_comments` ADD CONSTRAINT `tiktok_comments_video_id_fkey` FOREIGN KEY (`video_id`) REFERENCES `tiktok_videos`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
