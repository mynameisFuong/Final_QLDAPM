-- Additive only. Keep the durable send ledger; never cascade-delete send evidence.
CREATE TABLE `zalo_bulk_campaigns` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `account_id` VARCHAR(36) NOT NULL,
  `request_id` VARCHAR(36) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  `active_account_id` VARCHAR(36) NULL,
  `message_order` JSON NOT NULL,
  `interval_ms` INTEGER NOT NULL,
  `total` INTEGER NOT NULL,
  `pause_reason` VARCHAR(80) NULL,
  `lease_token` VARCHAR(36) NULL,
  `lease_until` DATETIME(3) NULL,
  `next_action_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `revision` INTEGER NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  `completed_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `zalo_bulk_campaigns_active_account_id_key` (`active_account_id`),
  UNIQUE INDEX `zalo_bulk_campaigns_user_id_request_id_key` (`user_id`, `request_id`),
  UNIQUE INDEX `zalo_bulk_campaign_content_key` (`user_id`, `account_id`, `fingerprint`),
  INDEX `zalo_bulk_campaigns_user_id_created_at_id_idx` (`user_id`, `created_at`, `id`),
  INDEX `zalo_bulk_campaigns_status_next_action_at_lease_until_idx` (`status`, `next_action_at`, `lease_until`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `zalo_bulk_recipients` (
  `id` VARCHAR(36) NOT NULL,
  `campaign_id` VARCHAR(36) NOT NULL,
  `row_number` INTEGER NOT NULL,
  `phone` VARCHAR(16) NOT NULL,
  `target_user_id` VARCHAR(40) NULL,
  `display_name` VARCHAR(255) NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  `error_code` VARCHAR(80) NULL,
  `provider_code` VARCHAR(32) NULL,
  `completed_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `zalo_bulk_recipients_campaign_id_phone_key` (`campaign_id`, `phone`),
  UNIQUE INDEX `zalo_bulk_recipients_campaign_id_target_user_id_key` (`campaign_id`, `target_user_id`),
  INDEX `zalo_bulk_recipients_campaign_id_status_row_number_idx` (`campaign_id`, `status`, `row_number`),
  CONSTRAINT `zalo_bulk_recipients_campaign_id_fkey` FOREIGN KEY (`campaign_id`) REFERENCES `zalo_bulk_campaigns` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `zalo_bulk_messages` (
  `id` VARCHAR(36) NOT NULL,
  `recipient_id` VARCHAR(36) NOT NULL,
  `position` INTEGER NOT NULL,
  `source_column` INTEGER NOT NULL,
  `content` TEXT NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  `provider_message_id` VARCHAR(255) NULL,
  `error_code` VARCHAR(80) NULL,
  `provider_code` VARCHAR(32) NULL,
  `attempted_at` DATETIME(3) NULL,
  `confirmed_at` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `zalo_bulk_messages_recipient_id_position_key` (`recipient_id`, `position`),
  INDEX `zalo_bulk_messages_status_recipient_id_idx` (`status`, `recipient_id`),
  CONSTRAINT `zalo_bulk_messages_recipient_id_fkey` FOREIGN KEY (`recipient_id`) REFERENCES `zalo_bulk_recipients` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `zalo_bulk_events` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `campaign_id` VARCHAR(36) NOT NULL,
  `kind` VARCHAR(32) NOT NULL,
  `data` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `zalo_bulk_events_campaign_id_id_idx` (`campaign_id`, `id`),
  CONSTRAINT `zalo_bulk_events_campaign_id_fkey` FOREIGN KEY (`campaign_id`) REFERENCES `zalo_bulk_campaigns` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
