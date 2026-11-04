-- Additive only. Apply after environment verification and a verified backup.
--
-- ENGINE=InnoDB is explicit on every table here: this database's default
-- storage engine is MyISAM (see `20261006120000_repair_zalo_tags_engine`),
-- whose 1000-byte key length cap this migration's own
-- `zalo_friends_account_id_name_idx` (account_id + a utf8mb4 VARCHAR(255))
-- exceeds. MyISAM also silently drops FOREIGN KEY constraints instead of
-- rejecting them, which is the failure mode that migration had to repair
-- after the fact — InnoDB is required up front here instead.
CREATE TABLE `zalo_friends` (
  `id` VARCHAR(36) NOT NULL,
  `account_id` VARCHAR(36) NOT NULL,
  `zalo_user_id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(255) NULL,
  `avatar` TEXT NULL,
  `profile` JSON NOT NULL,
  `last_seen_at` DATETIME(3) NOT NULL,
  `synced_at` DATETIME(3) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `zalo_friends_account_id_zalo_user_id_key` (`account_id`, `zalo_user_id`),
  INDEX `zalo_friends_account_id_name_idx` (`account_id`, `name`),
  INDEX `zalo_friends_zalo_user_id_idx` (`zalo_user_id`),
  CONSTRAINT `zalo_friends_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `zalo_personal_connections` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `zalo_friend_tags` (
  `friend_id` VARCHAR(36) NOT NULL,
  `tag_id` VARCHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`friend_id`, `tag_id`),
  INDEX `zalo_friend_tags_tag_id_idx` (`tag_id`),
  CONSTRAINT `zalo_friend_tags_friend_id_fkey` FOREIGN KEY (`friend_id`) REFERENCES `zalo_friends` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `zalo_friend_tags_tag_id_fkey` FOREIGN KEY (`tag_id`) REFERENCES `zalo_tags` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `zalo_friend_syncs` (
  `account_id` VARCHAR(36) NOT NULL,
  `run_id` VARCHAR(36) NULL,
  `status` ENUM('NEVER_SYNCED', 'QUEUED', 'RUNNING', 'SUCCESS', 'PARTIAL', 'ERROR') NOT NULL DEFAULT 'NEVER_SYNCED',
  `processed` INTEGER NOT NULL DEFAULT 0,
  `page` INTEGER NOT NULL DEFAULT 0,
  `started_at` DATETIME(3) NULL,
  `finished_at` DATETIME(3) NULL,
  `last_success_at` DATETIME(3) NULL,
  `lease_until` DATETIME(3) NULL,
  `error_code` VARCHAR(60) NULL,
  PRIMARY KEY (`account_id`),
  CONSTRAINT `zalo_friend_syncs_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `zalo_personal_connections` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
