-- AlterTable
ALTER TABLE `facebook_tokens` ADD COLUMN `fb_email` VARCHAR(191) NULL,
    ADD COLUMN `fb_name` VARCHAR(191) NULL,
    ADD COLUMN `fb_user_id` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `facebook_oauth_states` (
    `id` VARCHAR(36) NOT NULL,
    `state` VARCHAR(64) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `facebook_oauth_states_state_key`(`state`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `facebook_oauth_states` ADD CONSTRAINT `facebook_oauth_states_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
