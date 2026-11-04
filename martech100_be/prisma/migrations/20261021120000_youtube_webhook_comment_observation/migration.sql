CREATE TABLE `youtube_comment_watches` (
    `video_id` VARCHAR(32) NOT NULL,
    `comment_count` BIGINT NULL,
    `initialized_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`video_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `youtube_observed_comments` (
    `id` VARCHAR(256) NOT NULL,
    `video_id` VARCHAR(32) NOT NULL,
    `first_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `youtube_observed_comments_video_id_idx`(`video_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `youtube_comment_watches` ADD CONSTRAINT `youtube_comment_watches_video_id_fkey` FOREIGN KEY (`video_id`) REFERENCES `youtube_videos`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `youtube_observed_comments` ADD CONSTRAINT `youtube_observed_comments_video_id_fkey` FOREIGN KEY (`video_id`) REFERENCES `youtube_videos`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
