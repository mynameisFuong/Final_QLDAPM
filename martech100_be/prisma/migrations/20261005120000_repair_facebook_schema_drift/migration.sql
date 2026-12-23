-- Additive repair for the observed martech100_test Facebook schema drift.
--
-- Safety properties:
--   * no table or column is dropped;
--   * no existing token, Page, connection, request, or permission is replaced;
--   * every DDL statement is repeatable on MySQL 8 and MariaDB 10.5;
--   * link backfill is derived only from existing normalized OAuth relations.
--
-- `facebook_page_tokens` is intentionally not recreated. It was a transitional
-- table removed by the current data model; Page credentials now live in
-- `facebook_pages.page_access_token` (legacy) and
-- `facebook_page_access_connections.page_token_encrypted` (normalized OAuth).

-- Columns read by the current FacebookPage Prisma model.
SET @facebook_page_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_pages'
      AND COLUMN_NAME = 'link_status'
), 'DO 0', 'ALTER TABLE `facebook_pages` ADD COLUMN `link_status` ENUM(''LINKED'', ''NOT_LINKED'') NOT NULL DEFAULT ''LINKED''');
PREPARE facebook_page_stmt FROM @facebook_page_ddl;
EXECUTE facebook_page_stmt;
DEALLOCATE PREPARE facebook_page_stmt;

SET @facebook_page_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_pages'
      AND COLUMN_NAME = 'initial_synced_at'
), 'DO 0', 'ALTER TABLE `facebook_pages` ADD COLUMN `initial_synced_at` DATETIME(3) NULL');
PREPARE facebook_page_stmt FROM @facebook_page_ddl;
EXECUTE facebook_page_stmt;
DEALLOCATE PREPARE facebook_page_stmt;

-- Derive link status from the only reliable local signal: whether a legacy
-- Page access token is present. The predicates avoid touching rows that
-- already have the correct value, making this safe to repeat.
UPDATE `facebook_pages`
SET `link_status` = 'LINKED'
WHERE `page_access_token` IS NOT NULL
  AND CHAR_LENGTH(`page_access_token`) > 0
  AND `link_status` <> 'LINKED';

UPDATE `facebook_pages`
SET `link_status` = 'NOT_LINKED'
WHERE (`page_access_token` IS NULL OR CHAR_LENGTH(`page_access_token`) = 0)
  AND `link_status` <> 'NOT_LINKED';

-- The current Prisma model identifies a Page globally by Facebook page_id.
-- Current data was checked before this repair: 21 rows / 21 distinct page_id
-- values, so this additive unique index does not merge or delete anything.
SET @facebook_page_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_pages'
      AND INDEX_NAME = 'facebook_pages_page_id_key'
), 'DO 0', 'CREATE UNIQUE INDEX `facebook_pages_page_id_key` ON `facebook_pages` (`page_id`)');
PREPARE facebook_page_stmt FROM @facebook_page_ddl;
EXECUTE facebook_page_stmt;
DEALLOCATE PREPARE facebook_page_stmt;

-- Per-user audit relation used by both OAuth callback and manual-token sync.
-- It is InnoDB for transactional upserts. Foreign keys are intentionally not
-- added: the current parent tables `facebook_pages` and `users` are MyISAM,
-- and MariaDB cannot enforce an InnoDB FK that references a MyISAM table.
CREATE TABLE IF NOT EXISTS `facebook_page_user_links` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `facebook_page_user_links_page_id_user_id_key`
        (`page_id`, `user_id`),
    INDEX `facebook_page_user_links_user_id_idx` (`user_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- If the table was created by an earlier partial repair, ensure both indexes
-- still exist.
SET @facebook_page_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_user_links'
      AND INDEX_NAME = 'facebook_page_user_links_page_id_user_id_key'
), 'DO 0', 'CREATE UNIQUE INDEX `facebook_page_user_links_page_id_user_id_key` ON `facebook_page_user_links` (`page_id`, `user_id`)');
PREPARE facebook_page_stmt FROM @facebook_page_ddl;
EXECUTE facebook_page_stmt;
DEALLOCATE PREPARE facebook_page_stmt;

SET @facebook_page_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_user_links'
      AND INDEX_NAME = 'facebook_page_user_links_user_id_idx'
), 'DO 0', 'CREATE INDEX `facebook_page_user_links_user_id_idx` ON `facebook_page_user_links` (`user_id`)');
PREPARE facebook_page_stmt FROM @facebook_page_ddl;
EXECUTE facebook_page_stmt;
DEALLOCATE PREPARE facebook_page_stmt;

-- Safe provenance mapping:
--   facebook_page_access_connections.connection_id
--     -> facebook_connections.id -> facebook_connections.user_id
--   facebook_page_access_connections.page_id
--     -> facebook_page_resources.id -> facebook_page_resources.facebook_page_id
--     -> facebook_pages.page_id -> facebook_pages.id
--
-- Only connections that actually hold a Page credential are treated as a
-- historical user/Page link. GROUP BY collapses any duplicate connection
-- history, and ON DUPLICATE KEY UPDATE makes reruns non-duplicating.
INSERT INTO `facebook_page_user_links` (
    `id`, `page_id`, `user_id`, `created_at`, `updated_at`
)
SELECT
    UUID(),
    fp.`id`,
    fc.`user_id`,
    MIN(fpc.`created_at`),
    MAX(fpc.`updated_at`)
FROM `facebook_page_access_connections` AS fpc
INNER JOIN `facebook_page_resources` AS fpr
    ON fpr.`id` = fpc.`page_id`
INNER JOIN `facebook_connections` AS fc
    ON fc.`id` = fpc.`connection_id`
INNER JOIN `facebook_pages` AS fp
    ON fp.`page_id` = fpr.`facebook_page_id`
INNER JOIN `users` AS u
    ON u.`id` = fc.`user_id`
WHERE fpc.`page_token_encrypted` IS NOT NULL
  AND CHAR_LENGTH(fpc.`page_token_encrypted`) > 0
GROUP BY fp.`id`, fc.`user_id`
ON DUPLICATE KEY UPDATE
    `updated_at` = GREATEST(
        `facebook_page_user_links`.`updated_at`,
        VALUES(`updated_at`)
    );
