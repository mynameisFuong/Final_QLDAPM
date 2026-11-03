-- Repair for observed schema drift: `20261010010000_zalo_c1_state` was
-- marked applied, but on this DB (default storage engine MyISAM) it
-- actually failed partway through with "Specified key was too long; max
-- key length is 1000 bytes" while creating `zalo_message_receipts` — its
-- `zalo_receipts_message_lookup_idx` index (account_id + thread_id +
-- provider_message_id, utf8mb4) needs ~2184 bytes, over MyISAM's hard
-- 1000-byte cap but under InnoDB's 3072-byte one with DYNAMIC rows.
--
-- `zalo_conversation_preferences` (created earlier in that same migration,
-- before the failure) landed as MyISAM too, so its `FOREIGN KEY` clause was
-- silently dropped — same drift as `20261006120000_repair_zalo_tags_engine`.
-- `zalo_message_receipts` and `zalo_message_send_attempts` never got
-- created at all, which is what `ZaloInboxStateService.onModuleInit` needs
-- at startup.

ALTER TABLE `zalo_conversation_preferences` ENGINE=InnoDB;

-- On an environment whose default storage engine was already InnoDB when
-- `20261010010000_zalo_c1_state` ran (a fresh shadow DB, or a dev DB
-- configured that way), this FK was already created there and never
-- dropped — guard it so this repair stays a no-op instead of failing on a
-- duplicate name, same as `20261006120000_repair_zalo_tags_engine`.
SET @stmt = IF(
  NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zalo_conversation_preferences' AND CONSTRAINT_NAME = 'zalo_conversation_preferences_conversation_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'),
  'ALTER TABLE `zalo_conversation_preferences` ADD CONSTRAINT `zalo_conversation_preferences_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `zalo_conversations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE repair_stmt FROM @stmt;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

CREATE TABLE IF NOT EXISTS `zalo_message_receipts` (
 `id` VARCHAR(36) NOT NULL, `account_id` VARCHAR(36) NOT NULL, `event_key` CHAR(64) NOT NULL,
 `thread_id` VARCHAR(255) NOT NULL, `thread_type` ENUM('USER','GROUP') NOT NULL,
 `provider_message_id` VARCHAR(255) NOT NULL, `recipient_id` VARCHAR(255) NOT NULL,
 `kind` VARCHAR(16) NOT NULL, `observed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`id`), UNIQUE INDEX `zalo_message_receipts_account_id_event_key_key` (`account_id`,`event_key`),
 INDEX `zalo_receipts_message_lookup_idx` (`account_id`,`thread_id`,`provider_message_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `zalo_message_send_attempts` (
 `id` VARCHAR(36) NOT NULL, `user_id` VARCHAR(36) NOT NULL, `account_id` VARCHAR(36) NOT NULL,
 `request_id` VARCHAR(36) NOT NULL, `thread_id` VARCHAR(255) NOT NULL, `payload_hash` CHAR(64) NOT NULL,
 `status` VARCHAR(16) NOT NULL, `provider_message_id` VARCHAR(255) NULL, `error_code` VARCHAR(64) NULL,
 `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updated_at` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), UNIQUE INDEX `zalo_message_send_attempts_user_id_request_id_key` (`user_id`,`request_id`),
 INDEX `zalo_message_send_attempts_account_id_thread_id_idx` (`account_id`,`thread_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
