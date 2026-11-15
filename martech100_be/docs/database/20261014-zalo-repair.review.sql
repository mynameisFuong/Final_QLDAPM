-- REVIEW DRAFT ONLY: NOT EXECUTED. Requires explicit approval and verified backup.
-- Target: existing MariaDB 10.5.29 at 127.0.0.1:3308 / martech100_zalo_e2e.
-- Stop ONLY Backend first; keep the MariaDB container and its volume intact.
-- Use a client that stops at the first error. NEVER use --force.
-- DDL implicitly commits: this script is NOT atomically rolled back by ROLLBACK.
-- Preconditions intentionally reject partial/repeated execution: re-inspect first.
-- No migration ledger writes; no deletion or replacement of rows/tables/columns.
USE `martech100_zalo_e2e`;
SET SESSION lock_wait_timeout = 5;
SET SESSION innodb_lock_wait_timeout = 5;

-- On a failed guard, PREPARE references a nonexistent information_schema table
-- and fails BEFORE any repair DDL. Do not ignore or continue past this error.
SET @martech_guard_sql = IF(
  DATABASE() = 'martech100_zalo_e2e' AND VERSION() LIKE '10.5.%MariaDB%',
  'SELECT ''PASS: expected local database/version'' AS repair_guard',
  'SELECT * FROM information_schema.MARTECH_STOP_WRONG_DATABASE_OR_VERSION'
);
PREPARE martech_repair_guard FROM @martech_guard_sql;
EXECUTE martech_repair_guard;
DEALLOCATE PREPARE martech_repair_guard;

SET @martech_guard_sql = IF(
  (SELECT COUNT(*) FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND ENGINE = 'InnoDB'
      AND TABLE_NAME IN ('zalo_conversations', 'zalo_messages', 'zalo_tags',
                        'zalo_personal_connections', 'zalo_friend_tags',
                        'zalo_conversation_tags', 'zalo_friends')) = 7
  AND (SELECT COUNT(*) FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zalo_conversation_seen_by') = 0
  AND (SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND (
      (TABLE_NAME = 'zalo_conversations' AND COLUMN_NAME IN ('peer_seen_message_id', 'peer_seen_at'))
      OR (TABLE_NAME = 'zalo_messages' AND COLUMN_NAME IN ('deleted_at', 'mentions'))
      OR (TABLE_NAME = 'zalo_tags' AND COLUMN_NAME = 'user_id'))) = 0
  AND (SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'zalo_tags'
      AND COLUMN_NAME = 'account_id' AND COLUMN_TYPE = 'varchar(36)'
      AND IS_NULLABLE = 'NO') = 1
  AND (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zalo_tags'
      AND CONSTRAINT_NAME = 'zalo_tags_account_id_fkey'
      AND REFERENCED_TABLE_NAME = 'zalo_personal_connections'
      AND DELETE_RULE = 'CASCADE' AND UPDATE_RULE = 'CASCADE') = 1,
  'SELECT ''PASS: expected starting Zalo schema'' AS repair_guard',
  'SELECT * FROM information_schema.MARTECH_STOP_UNEXPECTED_OR_PARTIAL_SCHEMA'
);
PREPARE martech_repair_guard FROM @martech_guard_sql;
EXECUTE martech_repair_guard;
DEALLOCATE PREPARE martech_repair_guard;

SET @martech_guard_sql = IF(
  (SELECT COUNT(*) FROM zalo_tags t
    LEFT JOIN zalo_personal_connections a ON a.id = t.account_id
    LEFT JOIN users u ON u.id = a.user_id
    WHERE a.id IS NULL OR u.id IS NULL) = 0
  AND (SELECT COUNT(*) FROM (
    SELECT a.user_id, t.name FROM zalo_tags t
    JOIN zalo_personal_connections a ON a.id = t.account_id
    GROUP BY a.user_id, t.name HAVING COUNT(*) > 1
  ) duplicate_names) = 0
  AND (SELECT COUNT(*) FROM zalo_conversation_tags ct
    JOIN zalo_tags t ON t.id = ct.tag_id
    JOIN zalo_personal_connections ta ON ta.id = t.account_id
    JOIN zalo_conversations c ON c.id = ct.conversation_id
    JOIN zalo_personal_connections ca ON ca.id = c.zalo_account_id
    WHERE ta.user_id <> ca.user_id) = 0
  AND (SELECT COUNT(*) FROM zalo_friend_tags ft
    JOIN zalo_tags t ON t.id = ft.tag_id
    JOIN zalo_personal_connections ta ON ta.id = t.account_id
    JOIN zalo_friends f ON f.id = ft.friend_id
    JOIN zalo_personal_connections fa ON fa.id = f.account_id
    WHERE ta.user_id <> fa.user_id) = 0,
  'SELECT ''PASS: tag owners/uniqueness/isolation'' AS repair_guard',
  'SELECT * FROM information_schema.MARTECH_STOP_TAG_OWNER_OR_DUPLICATE_CONFLICT'
);
PREPARE martech_repair_guard FROM @martech_guard_sql;
EXECUTE martech_repair_guard;
DEALLOCATE PREPARE martech_repair_guard;

ALTER TABLE `zalo_conversations`
  ADD COLUMN `peer_seen_message_id` VARCHAR(191) NULL,
  ADD COLUMN `peer_seen_at` DATETIME(3) NULL;

ALTER TABLE `zalo_messages`
  ADD COLUMN `deleted_at` DATETIME(3) NULL,
  ADD COLUMN `mentions` JSON NULL;

CREATE TABLE `zalo_conversation_seen_by` (
  `id` VARCHAR(36) NOT NULL,
  `conversation_id` VARCHAR(36) NOT NULL,
  `member_id` VARCHAR(191) NOT NULL,
  `member_name` VARCHAR(191) NULL,
  `avatar_url` TEXT NULL,
  `seen_message_id` VARCHAR(191) NOT NULL,
  `seen_at` DATETIME(3) NOT NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `zalo_conversation_seen_by_conversation_id_member_id_key`
    (`conversation_id`, `member_id`),
  CONSTRAINT `zalo_conversation_seen_by_conversation_id_fkey`
    FOREIGN KEY (`conversation_id`) REFERENCES `zalo_conversations` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Keep each existing tag ID, name, color, account_id and every join row.
-- Do NOT copy the DELETE/deduplication steps in the original tags migration.
ALTER TABLE `zalo_tags` ADD COLUMN `user_id` VARCHAR(36) NULL AFTER `account_id`;

START TRANSACTION;
UPDATE `zalo_tags` t
JOIN `zalo_personal_connections` a ON a.id = t.account_id
SET t.user_id = a.user_id
WHERE t.user_id IS NULL;
COMMIT;

-- Existing account_id values remain unchanged, but future user-scoped tag
-- inserts omit account_id. Allow NULL. A legacy account removal must retain
-- the user's tags and links, so replace only this FK's delete rule with SET NULL.
-- MariaDB 10.5 cannot reuse the dropped constraint's name in this same ALTER:
-- use a distinct name for the retained legacy-account relationship.
ALTER TABLE `zalo_tags`
  DROP FOREIGN KEY `zalo_tags_account_id_fkey`,
  MODIFY COLUMN `account_id` VARCHAR(36) NULL,
  MODIFY COLUMN `user_id` VARCHAR(36) NOT NULL,
  ADD UNIQUE INDEX `zalo_tags_user_id_name_key` (`user_id`, `name`),
  ADD CONSTRAINT `zalo_tags_legacy_account_id_fkey`
    FOREIGN KEY (`account_id`) REFERENCES `zalo_personal_connections` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE;

-- No users/organizations/CRM rows or permissions are modified.
-- Do NOT enable automatic migrations or mark old migrations applied blindly.
