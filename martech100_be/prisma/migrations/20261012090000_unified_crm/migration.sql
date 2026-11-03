-- CreateTable
CREATE TABLE `crm_profiles` (
    `id` VARCHAR(36) NOT NULL,
    `scope_key` VARCHAR(80) NOT NULL,
    `name` VARCHAR(255) NULL,
    `avatar_url` TEXT NULL,
    `phone` VARCHAR(60) NULL,
    `email` VARCHAR(255) NULL,
    `source` VARCHAR(32) NOT NULL,
    `created_by` VARCHAR(36) NOT NULL,
    `assigned_to` VARCHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `crm_profiles_scope_key_updated_at_id_idx`(`scope_key`, `updated_at`, `id`),
    INDEX `crm_profiles_scope_key_assigned_to_updated_at_idx`(`scope_key`, `assigned_to`, `updated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_identities` (
    `id` VARCHAR(36) NOT NULL,
    `scope_key` VARCHAR(80) NOT NULL,
    `profile_id` VARCHAR(36) NOT NULL,
    `channel` ENUM('FACEBOOK', 'ZALO') NOT NULL,
    `account_id` VARCHAR(36) NOT NULL,
    `external_id` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `crm_identities_profile_id_channel_idx`(`profile_id`, `channel`),
    INDEX `crm_identities_scope_key_channel_account_id_idx`(`scope_key`, `channel`, `account_id`),
    UNIQUE INDEX `crm_identity_source_key`(`scope_key`, `channel`, `account_id`, `external_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_tags` (
    `id` VARCHAR(36) NOT NULL,
    `scope_key` VARCHAR(80) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `color` VARCHAR(7) NOT NULL DEFAULT '#2563EB',

    UNIQUE INDEX `crm_tags_scope_key_name_key`(`scope_key`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_profile_tags` (
    `profile_id` VARCHAR(36) NOT NULL,
    `tag_id` VARCHAR(36) NOT NULL,

    INDEX `crm_profile_tags_tag_id_idx`(`tag_id`),
    PRIMARY KEY (`profile_id`, `tag_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `crm_activities` (
    `id` VARCHAR(36) NOT NULL,
    `scope_key` VARCHAR(80) NOT NULL,
    `profile_id` VARCHAR(36) NULL,
    `actor_id` VARCHAR(36) NOT NULL,
    `action` VARCHAR(40) NOT NULL,
    `data` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `crm_activities_profile_id_created_at_id_idx`(`profile_id`, `created_at`, `id`),
    INDEX `crm_activities_scope_key_created_at_idx`(`scope_key`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `crm_identities` ADD CONSTRAINT `crm_identities_profile_id_fkey` FOREIGN KEY (`profile_id`) REFERENCES `crm_profiles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `crm_profile_tags` ADD CONSTRAINT `crm_profile_tags_profile_id_fkey` FOREIGN KEY (`profile_id`) REFERENCES `crm_profiles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `crm_profile_tags` ADD CONSTRAINT `crm_profile_tags_tag_id_fkey` FOREIGN KEY (`tag_id`) REFERENCES `crm_tags`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `crm_activities` ADD CONSTRAINT `crm_activities_profile_id_fkey` FOREIGN KEY (`profile_id`) REFERENCES `crm_profiles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
