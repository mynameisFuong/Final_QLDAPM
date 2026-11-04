-- Preserve daily cumulative engagement counters for historical analysis.
CREATE TABLE `tiktok_video_metric_snapshots` (
    `id` VARCHAR(36) NOT NULL,
    `account_id` VARCHAR(36) NOT NULL,
    `video_id` VARCHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `views` BIGINT NULL,
    `likes` BIGINT NULL,
    `comments` BIGINT NULL,
    `shares` BIGINT NULL,
    `captured_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tiktok_video_metric_snapshots_video_id_date_key`(`video_id`, `date`),
    INDEX `tiktok_video_metric_snapshots_account_id_date_idx`(`account_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Existing counters become the first available snapshot. Adding seven hours
-- assigns the sync instant to its Asia/Ho_Chi_Minh calendar day.
INSERT INTO `tiktok_video_metric_snapshots`
    (`id`, `account_id`, `video_id`, `date`, `views`, `likes`, `comments`, `shares`, `captured_at`)
SELECT
    UUID(), `account_id`, `id`, DATE(DATE_ADD(`synced_at`, INTERVAL 7 HOUR)),
    `views`, `likes`, `comments`, `shares`, `synced_at`
FROM `tiktok_videos`;

ALTER TABLE `tiktok_video_metric_snapshots`
    ADD CONSTRAINT `tiktok_video_metric_snapshots_account_id_fkey`
    FOREIGN KEY (`account_id`) REFERENCES `tiktok_accounts`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `tiktok_video_metric_snapshots`
    ADD CONSTRAINT `tiktok_video_metric_snapshots_video_id_fkey`
    FOREIGN KEY (`video_id`) REFERENCES `tiktok_videos`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;
