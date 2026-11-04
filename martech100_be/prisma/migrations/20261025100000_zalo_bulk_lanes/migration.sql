CREATE TABLE `zalo_bulk_lanes` (
  `id` VARCHAR(36) NOT NULL,
  `campaign_id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `account_id` VARCHAR(36) NOT NULL,
  `interval_ms` INT NOT NULL,
  `position` INT NOT NULL DEFAULT 0,
  `status` VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  `active_account_id` VARCHAR(36) NULL,
  `pause_reason` VARCHAR(80) NULL,
  `last_error_code` VARCHAR(80) NULL,
  `lease_token` VARCHAR(36) NULL,
  `lease_until` DATETIME(3) NULL,
  `next_action_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `next_lookup_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `backoff_level` INT NOT NULL DEFAULT 0,
  `failure_streak` INT NOT NULL DEFAULT 0,
  `revision` INT NOT NULL DEFAULT 0,
  `total` INT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  `completed_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `zalo_bulk_lanes_active_account_id_key` (`active_account_id`),
  UNIQUE INDEX `zalo_bulk_lanes_campaign_id_account_id_key` (`campaign_id`, `account_id`),
  INDEX `zalo_bulk_lanes_status_next_action_at_lease_until_idx` (`status`, `next_action_at`, `lease_until`),
  CONSTRAINT `zalo_bulk_lanes_campaign_id_fkey` FOREIGN KEY (`campaign_id`) REFERENCES `zalo_bulk_campaigns` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

ALTER TABLE `zalo_bulk_recipients` ADD COLUMN `lane_id` VARCHAR(36) NULL;

INSERT INTO `zalo_bulk_lanes` (
  `id`, `campaign_id`, `user_id`, `account_id`, `interval_ms`, `status`,
  `active_account_id`, `pause_reason`, `last_error_code`, `lease_token`,
  `lease_until`, `next_action_at`, `next_lookup_at`, `backoff_level`,
  `failure_streak`, `revision`, `total`, `created_at`, `updated_at`, `completed_at`
)
SELECT
  `id`, `id`, `user_id`, `account_id`, `interval_ms`, `status`,
  `active_account_id`, `pause_reason`, `last_error_code`, `lease_token`,
  `lease_until`, `next_action_at`, `next_lookup_at`, `backoff_level`,
  `failure_streak`, `revision`, `total`, `created_at`, `updated_at`, `completed_at`
FROM `zalo_bulk_campaigns`;

UPDATE `zalo_bulk_recipients` SET `lane_id` = `campaign_id`;

ALTER TABLE `zalo_bulk_recipients`
  MODIFY `lane_id` VARCHAR(36) NOT NULL,
  ADD INDEX `zalo_bulk_recipients_lane_id_status_row_number_idx` (`lane_id`, `status`, `row_number`),
  ADD CONSTRAINT `zalo_bulk_recipients_lane_id_fkey` FOREIGN KEY (`lane_id`) REFERENCES `zalo_bulk_lanes` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
