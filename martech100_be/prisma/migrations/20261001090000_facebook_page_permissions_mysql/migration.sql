-- MariaDB 10.5 / InnoDB. Additive; existing MyISAM tables and migration history are unchanged.
-- user_id and reviewed_by references to legacy users are enforced by the application.
-- pending_guard is database-generated: one PENDING row per user/page, unlimited historical rows.
-- CreateTable
CREATE TABLE `facebook_connections` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `facebook_user_id` VARCHAR(191) NOT NULL,
    `facebook_name` VARCHAR(191) NOT NULL,
    `access_token_encrypted` TEXT NOT NULL,
    `expires_at` DATETIME(3) NULL,
    `status` ENUM('ACTIVE', 'EXPIRED', 'REVOKED', 'DISCONNECTED') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `facebook_connections_user_id_idx`(`user_id`),
    INDEX `facebook_connections_facebook_user_id_idx`(`facebook_user_id`),
    INDEX `facebook_connections_status_idx`(`status`),
    UNIQUE INDEX `facebook_connections_user_id_facebook_user_id_key`(`user_id`, `facebook_user_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `facebook_page_resources` (
    `id` VARCHAR(36) NOT NULL,
    `facebook_page_id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `category` VARCHAR(191) NULL,
    `picture_url` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `facebook_page_resources_facebook_page_id_key`(`facebook_page_id`),
    INDEX `facebook_page_resources_facebook_page_id_idx`(`facebook_page_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `facebook_page_access_connections` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `connection_id` VARCHAR(36) NOT NULL,
    `page_token_encrypted` TEXT NULL,
    `token_expires_at` DATETIME(3) NULL,
    `status` ENUM('ACTIVE', 'UNAVAILABLE', 'REVOKED') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `facebook_page_access_connections_page_id_idx`(`page_id`),
    INDEX `facebook_page_access_connections_connection_id_idx`(`connection_id`),
    INDEX `facebook_page_access_connections_status_idx`(`status`),
    UNIQUE INDEX `facebook_page_access_connections_page_id_connection_id_key`(`page_id`, `connection_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `page_access_requests` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `requested_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `reviewed_at` DATETIME(3) NULL,
    `reviewed_by` VARCHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `pending_guard` INTEGER GENERATED ALWAYS AS (CASE WHEN `status` = 'PENDING' THEN 1 ELSE NULL END) STORED,

    INDEX `page_access_requests_user_id_idx`(`user_id`),
    INDEX `page_access_requests_page_id_idx`(`page_id`),
    INDEX `page_access_requests_reviewed_by_idx`(`reviewed_by`),
    INDEX `page_access_requests_status_idx`(`status`),
    INDEX `page_access_requests_requested_at_idx`(`requested_at`),
    UNIQUE INDEX `page_access_requests_one_pending`(`user_id`, `page_id`, `pending_guard`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_page_permissions` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `can_view` BOOLEAN NOT NULL DEFAULT false,
    `can_create_post` BOOLEAN NOT NULL DEFAULT false,
    `can_reply_comment` BOOLEAN NOT NULL DEFAULT false,
    `can_reply_message` BOOLEAN NOT NULL DEFAULT false,
    `can_view_analytics` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `user_page_permissions_user_id_idx`(`user_id`),
    INDEX `user_page_permissions_page_id_idx`(`page_id`),
    UNIQUE INDEX `user_page_permissions_user_id_page_id_key`(`user_id`, `page_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `facebook_page_access_connections` ADD CONSTRAINT `facebook_page_access_connections_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_page_resources`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `facebook_page_access_connections` ADD CONSTRAINT `facebook_page_access_connections_connection_id_fkey` FOREIGN KEY (`connection_id`) REFERENCES `facebook_connections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `page_access_requests` ADD CONSTRAINT `page_access_requests_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_page_resources`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_page_permissions` ADD CONSTRAINT `user_page_permissions_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_page_resources`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

