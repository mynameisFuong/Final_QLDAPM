-- Additive migration only. It does not alter Facebook integration tables.
-- user_id is application-enforced because users may use a legacy storage engine.
-- CreateTable
CREATE TABLE `zalo_personal_connections` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `external_user_id` VARCHAR(191) NULL,
    `display_name` VARCHAR(191) NULL,
    `avatar_url` TEXT NULL,
    `status` ENUM('CONNECTED', 'DISCONNECTED') NOT NULL DEFAULT 'CONNECTED',
    `connection_method` VARCHAR(191) NULL,
    `encrypted_credential` TEXT NULL,
    `connected_at` DATETIME(3) NULL,
    `last_seen_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `zalo_personal_connections_user_id_key`(`user_id`),
    INDEX `zalo_personal_connections_status_idx`(`status`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
