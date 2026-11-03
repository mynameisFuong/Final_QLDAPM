-- Separate TikTok API for Business authorization and comment-sync status.
ALTER TABLE `tiktok_comments` ADD COLUMN `image_url` TEXT NULL;

CREATE TABLE `tiktok_business_credentials` (
    `account_id` VARCHAR(36) NOT NULL,
    `business_open_id` VARCHAR(128) NOT NULL,
    `access_token` TEXT NOT NULL,
    `refresh_token` TEXT NOT NULL,
    `access_expires_at` DATETIME(3) NOT NULL,
    `last_synced_at` DATETIME(3) NULL,
    `last_sync_status` VARCHAR(16) NOT NULL DEFAULT 'NEVER',
    `last_sync_error` VARCHAR(500) NULL,
    `sync_truncated` BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (`account_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tiktok_business_oauth_states` (
    `state_hash` VARCHAR(64) NOT NULL,
    `account_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    INDEX `tiktok_business_oauth_states_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`state_hash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tiktok_business_credentials` ADD CONSTRAINT `tiktok_business_credentials_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `tiktok_accounts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `tiktok_business_oauth_states` ADD CONSTRAINT `tiktok_business_oauth_states_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `tiktok_accounts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `tiktok_business_oauth_states` ADD CONSTRAINT `tiktok_business_oauth_states_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
