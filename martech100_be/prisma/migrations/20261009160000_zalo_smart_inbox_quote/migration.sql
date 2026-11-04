ALTER TABLE `zalo_messages`
  ADD COLUMN `quote_data` JSON NULL,
  ADD COLUMN `quoted_message` JSON NULL;

CREATE TABLE `zalo_inbox_actions` (
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(36) NOT NULL,
  `request_id` VARCHAR(36) NOT NULL,
  `payload_hash` VARCHAR(64) NOT NULL,
  `status` VARCHAR(20) NOT NULL,
  `response` JSON NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `zalo_inbox_actions_owner_id_request_id_key` (`owner_id`, `request_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;
