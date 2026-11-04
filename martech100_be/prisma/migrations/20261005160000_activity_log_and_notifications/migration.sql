CREATE TABLE `activity_logs` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NULL,
  `type` VARCHAR(191) NOT NULL,
  `path` VARCHAR(191) NULL,
  `metadata` JSON NULL,
  `ip` VARCHAR(191) NULL,
  `user_agent` VARCHAR(191) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `activity_logs_type_created_at_idx`(`type`, `created_at`),
  INDEX `activity_logs_user_id_created_at_idx`(`user_id`, `created_at`),
  PRIMARY KEY (`id`)
);

CREATE TABLE `notifications` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `type` VARCHAR(191) NOT NULL,
  `title` VARCHAR(191) NOT NULL,
  `body` TEXT NULL,
  `link` VARCHAR(191) NULL,
  `data` JSON NULL,
  `dedupe_key` VARCHAR(191) NULL,
  `read_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `notifications_user_id_read_at_created_at_idx`(`user_id`, `read_at`, `created_at`),
  PRIMARY KEY (`id`)
);
