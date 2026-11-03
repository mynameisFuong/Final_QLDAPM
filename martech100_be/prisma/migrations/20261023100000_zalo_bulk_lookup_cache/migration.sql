CREATE TABLE `zalo_bulk_lookup_cache` (
  `account_id` VARCHAR(36) NOT NULL,
  `phone` VARCHAR(16) NOT NULL,
  `outcome` VARCHAR(24) NOT NULL,
  `target_user_id` VARCHAR(40) NULL,
  `display_name` VARCHAR(255) NULL,
  `error_code` VARCHAR(80) NULL,
  `provider_code` VARCHAR(32) NULL,
  `error_detail` VARCHAR(255) NULL,
  `resolved_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`account_id`, `phone`),
  INDEX `zalo_bulk_lookup_cache_resolved_at_idx` (`resolved_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE INDEX `zalo_bulk_messages_attempted_at_idx` ON `zalo_bulk_messages` (`attempted_at`);
