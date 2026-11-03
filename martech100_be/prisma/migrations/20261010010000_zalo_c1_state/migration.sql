-- C1 additive migration. Review/approve before applying. Does not alter credentials.
ALTER TABLE `zalo_messages` ADD COLUMN `inbox_received_at` DATETIME(3) NULL;
CREATE INDEX `zalo_messages_unread_idx` ON `zalo_messages` (`conversation_id`,`inbox_received_at`);
CREATE TABLE `zalo_conversation_preferences` (
 `id` VARCHAR(36) NOT NULL, `user_id` VARCHAR(36) NOT NULL,
 `conversation_id` VARCHAR(36) NOT NULL, `muted` BOOLEAN NOT NULL DEFAULT false,
 `mute_until` DATETIME(3) NULL, `pinned_at` DATETIME(3) NULL,
 `marked_unread` BOOLEAN NOT NULL DEFAULT false, `read_at` DATETIME(3) NULL,
 `legacy_unread_count` INTEGER NOT NULL DEFAULT 0, `updated_at` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), UNIQUE INDEX `zalo_conversation_preferences_user_id_conversation_id_key` (`user_id`,`conversation_id`),
 CONSTRAINT `zalo_conversation_preferences_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `zalo_conversations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- Preserve legacy unread totals and pins for the private account owner.
INSERT INTO `zalo_conversation_preferences` (`id`,`user_id`,`conversation_id`,`pinned_at`,`legacy_unread_count`,`updated_at`)
 SELECT UUID(), a.user_id, c.id, c.pinned_at, GREATEST(c.unread_count,0), CURRENT_TIMESTAMP(3)
 FROM `zalo_conversations` c JOIN `zalo_personal_connections` a ON a.id=c.zalo_account_id;
CREATE TABLE `zalo_message_receipts` (
 `id` VARCHAR(36) NOT NULL, `account_id` VARCHAR(36) NOT NULL, `event_key` CHAR(64) NOT NULL,
 `thread_id` VARCHAR(255) NOT NULL, `thread_type` ENUM('USER','GROUP') NOT NULL,
 `provider_message_id` VARCHAR(255) NOT NULL, `recipient_id` VARCHAR(255) NOT NULL,
 `kind` VARCHAR(16) NOT NULL, `observed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`id`), UNIQUE INDEX `zalo_message_receipts_account_id_event_key_key` (`account_id`,`event_key`),
 INDEX `zalo_receipts_message_lookup_idx` (`account_id`,`thread_id`,`provider_message_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `zalo_message_send_attempts` (
 `id` VARCHAR(36) NOT NULL, `user_id` VARCHAR(36) NOT NULL, `account_id` VARCHAR(36) NOT NULL,
 `request_id` VARCHAR(36) NOT NULL, `thread_id` VARCHAR(255) NOT NULL, `payload_hash` CHAR(64) NOT NULL,
 `status` VARCHAR(16) NOT NULL, `provider_message_id` VARCHAR(255) NULL, `error_code` VARCHAR(64) NULL,
 `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updated_at` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), UNIQUE INDEX `zalo_message_send_attempts_user_id_request_id_key` (`user_id`,`request_id`),
 INDEX `zalo_message_send_attempts_account_id_thread_id_idx` (`account_id`,`thread_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
