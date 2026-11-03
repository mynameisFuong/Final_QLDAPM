-- MariaDB 10.5 / InnoDB. Additive; existing MyISAM tables and migration history are unchanged.
-- user_id / invited_by references to legacy users are enforced by the application.
-- pending_guard is database-generated: one PENDING row per user/org, unlimited historical rows.
-- CreateTable
CREATE TABLE `organization_invites` (
    `id` VARCHAR(36) NOT NULL,
    `org_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `invited_by` VARCHAR(36) NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `responded_at` DATETIME(3) NULL,
    `pending_guard` INTEGER GENERATED ALWAYS AS (CASE WHEN `status` = 'PENDING' THEN 1 ELSE NULL END) STORED,

    INDEX `organization_invites_org_id_status_idx`(`org_id`, `status`),
    INDEX `organization_invites_user_id_status_idx`(`user_id`, `status`),
    UNIQUE INDEX `organization_invites_one_pending`(`user_id`, `org_id`, `pending_guard`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `organization_invites` ADD CONSTRAINT `organization_invites_org_id_fkey` FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
