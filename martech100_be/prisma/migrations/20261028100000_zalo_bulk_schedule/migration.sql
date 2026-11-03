ALTER TABLE `zalo_bulk_campaigns`
  ADD COLUMN `scheduled_at` DATETIME(3) NULL,
  ADD COLUMN `schedule_timezone` VARCHAR(40) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh';

ALTER TABLE `zalo_bulk_lanes`
  ADD COLUMN `scheduled_at` DATETIME(3) NULL,
  ADD INDEX `zalo_bulk_lanes_status_scheduled_at_created_at_idx` (`status`, `scheduled_at`, `created_at`),
  ADD INDEX `zalo_bulk_lanes_status_account_id_scheduled_at_idx` (`status`, `account_id`, `scheduled_at`);

CREATE TABLE `zalo_bulk_sources` (
  `campaign_id` VARCHAR(36) NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `sha256` CHAR(64) NOT NULL,
  `size` INT NOT NULL,
  `data` LONGBLOB NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`campaign_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;
