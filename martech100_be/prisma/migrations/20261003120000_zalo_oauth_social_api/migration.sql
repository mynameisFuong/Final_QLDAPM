-- Additive migration only. Official Zalo Social API OAuth (v4/PKCE), distinct
-- from the unofficial QR-login zalo_personal_connections table.
-- user_id is application-enforced: users uses a legacy MyISAM storage
-- engine, which an InnoDB foreign key cannot reference (errno 150).
-- CreateTable
CREATE TABLE `zalo_oauth_states` (
    `id` VARCHAR(36) NOT NULL,
    `state` VARCHAR(64) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `code_verifier` VARCHAR(128) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `zalo_oauth_states_state_key`(`state`),
    INDEX `zalo_oauth_states_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `zalo_connections` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `zalo_user_id` VARCHAR(191) NOT NULL,
    `zalo_name` VARCHAR(191) NULL,
    `avatar_url` TEXT NULL,
    `access_token_encrypted` TEXT NOT NULL,
    `refresh_token_encrypted` TEXT NOT NULL,
    `expires_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `zalo_connections_user_id_key`(`user_id`),
    UNIQUE INDEX `zalo_connections_zalo_user_id_key`(`zalo_user_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
