-- AlterTable: linked-Facebook-account avatar, shown on the Settings page.
ALTER TABLE `facebook_tokens` ADD COLUMN `fb_avatar_url` VARCHAR(191) NULL;

-- CreateTable: per-user preferences (theme / language / timezone).
CREATE TABLE `user_settings` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `theme` ENUM('light', 'dark', 'system') NOT NULL DEFAULT 'system',
    `language` VARCHAR(10) NOT NULL DEFAULT 'vi',
    `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    `notify_token_expiry` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `user_settings_user_id_key`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_settings` ADD CONSTRAINT `user_settings_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
