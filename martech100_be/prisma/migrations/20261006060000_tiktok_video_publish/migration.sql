CREATE TABLE `tiktok_publish_jobs` (
    `id` VARCHAR(36) NOT NULL,
    `account_id` VARCHAR(36) NOT NULL,
    `requested_by_id` VARCHAR(36) NULL,
    `publish_id` VARCHAR(128) NOT NULL,
    `upload_url` TEXT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `file_size` BIGINT NOT NULL,
    `mime_type` VARCHAR(50) NOT NULL,
    `chunk_size` INTEGER NOT NULL,
    `total_chunks` INTEGER NOT NULL,
    `bytes_uploaded` BIGINT NOT NULL DEFAULT 0,
    `title` TEXT NOT NULL,
    `privacy_level` VARCHAR(40) NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'UPLOADING',
    `fail_reason` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `tiktok_publish_jobs_publish_id_key`(`publish_id`),
    INDEX `tiktok_publish_jobs_account_id_created_at_idx`(`account_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tiktok_publish_jobs` ADD CONSTRAINT `tiktok_publish_jobs_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `tiktok_accounts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
