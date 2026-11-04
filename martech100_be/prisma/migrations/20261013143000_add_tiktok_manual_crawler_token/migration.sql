CREATE TABLE `tiktok_crawler_credentials` (
    `id` VARCHAR(32) NOT NULL,
    `token_encrypted` TEXT NOT NULL,
    `token_suffix` VARCHAR(8) NOT NULL,
    `updated_by_id` VARCHAR(36) NULL,
    `last_failed_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
