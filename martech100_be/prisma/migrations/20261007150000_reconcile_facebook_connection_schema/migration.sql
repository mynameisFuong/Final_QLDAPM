-- Reconcile the Facebook connection tables (and a few FKs) with schema.prisma.
--
-- Why a new migration instead of editing history: databases that already ran
-- 20261001090000_facebook_page_permissions_mysql, 20261001152025_* and the
-- 20261005* repair migrations hold the two Facebook connection tables with
-- their roles SWAPPED relative to the current Prisma models:
--
--   model FacebookPageAccessConnection  -> facebook_page_access_connections
--       (OAuth connection <-> page, page_token_encrypted, status ...)
--   model FacebookPageConnection        -> facebook_page_connections
--       (user <-> page link: page_id, user_id)
--
--   but the database has
--     facebook_page_connections   = the OAuth table
--     facebook_page_user_links    = the user <-> page link table
--
-- Every statement below checks the live schema first, so the migration is a
-- no-op on a database that is already in the target shape and is safe to
-- re-run by hand. Nothing is dropped or rewritten: tables are only renamed,
-- indexes renamed, and foreign keys (re)created. A foreign key is created only
-- when the child table has no orphan rows; an orphaned FK is skipped (never
-- "fixed" by deleting data) and stays reported by `prisma migrate diff`.

-- ===== A. OAuth table -> facebook_page_access_connections =====

-- A1 drop old page FK (name embeds the old table name)
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND COLUMN_NAME = 'connection_id') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND CONSTRAINT_NAME = 'facebook_page_connections_page_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1,
  'ALTER TABLE `facebook_page_connections` DROP FOREIGN KEY `facebook_page_connections_page_id_fkey`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- A2 drop old connection FK
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND COLUMN_NAME = 'connection_id') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND CONSTRAINT_NAME = 'facebook_page_connections_connection_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1,
  'ALTER TABLE `facebook_page_connections` DROP FOREIGN KEY `facebook_page_connections_connection_id_fkey`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- A3 rename the OAuth table
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND COLUMN_NAME = 'connection_id') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections') = 1,
  'RENAME TABLE `facebook_page_connections` TO `facebook_page_access_connections`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- A4 rename index facebook_page_connections_page_id_idx
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND COLUMN_NAME = 'connection_id') = 1 AND (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND INDEX_NAME = 'facebook_page_connections_page_id_idx') > 0 AND NOT (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND INDEX_NAME = 'facebook_page_access_connections_page_id_idx') > 0,
  'ALTER TABLE `facebook_page_access_connections` RENAME INDEX `facebook_page_connections_page_id_idx` TO `facebook_page_access_connections_page_id_idx`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- A4 rename index facebook_page_connections_connection_id_idx
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND COLUMN_NAME = 'connection_id') = 1 AND (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND INDEX_NAME = 'facebook_page_connections_connection_id_idx') > 0 AND NOT (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND INDEX_NAME = 'facebook_page_access_connections_connection_id_idx') > 0,
  'ALTER TABLE `facebook_page_access_connections` RENAME INDEX `facebook_page_connections_connection_id_idx` TO `facebook_page_access_connections_connection_id_idx`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- A4 rename index facebook_page_connections_status_idx
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND COLUMN_NAME = 'connection_id') = 1 AND (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND INDEX_NAME = 'facebook_page_connections_status_idx') > 0 AND NOT (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND INDEX_NAME = 'facebook_page_access_connections_status_idx') > 0,
  'ALTER TABLE `facebook_page_access_connections` RENAME INDEX `facebook_page_connections_status_idx` TO `facebook_page_access_connections_status_idx`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- A4 rename index facebook_page_connections_page_id_connection_id_key
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND COLUMN_NAME = 'connection_id') = 1 AND (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND INDEX_NAME = 'facebook_page_connections_page_id_connection_id_key') > 0 AND NOT (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND INDEX_NAME = 'facebook_page_access_connections_page_id_connection_id_key') > 0,
  'ALTER TABLE `facebook_page_access_connections` RENAME INDEX `facebook_page_connections_page_id_connection_id_key` TO `facebook_page_access_connections_page_id_connection_id_key`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- A5 FK page_id -> facebook_page_resources
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_resources') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND COLUMN_NAME = 'connection_id') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND CONSTRAINT_NAME = 'facebook_page_access_connections_page_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `facebook_page_access_connections` c LEFT JOIN `facebook_page_resources` p ON p.`id` = c.`page_id` WHERE c.`page_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `facebook_page_access_connections` ADD CONSTRAINT `facebook_page_access_connections_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_page_resources`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- A6 FK connection_id -> facebook_connections
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND COLUMN_NAME = 'connection_id') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_access_connections' AND CONSTRAINT_NAME = 'facebook_page_access_connections_connection_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `facebook_page_access_connections` c LEFT JOIN `facebook_connections` p ON p.`id` = c.`connection_id` WHERE c.`connection_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `facebook_page_access_connections` ADD CONSTRAINT `facebook_page_access_connections_connection_id_fkey` FOREIGN KEY (`connection_id`) REFERENCES `facebook_connections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- ===== B. user <-> page link table -> facebook_page_connections =====

-- B1 rename the user<->page table (only once the name is free)
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_user_links') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections') = 1,
  'RENAME TABLE `facebook_page_user_links` TO `facebook_page_connections`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- B2 rename unique index
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND COLUMN_NAME = 'user_id') = 1 AND (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND INDEX_NAME = 'facebook_page_user_links_page_id_user_id_key') > 0 AND NOT (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND INDEX_NAME = 'facebook_page_connections_page_id_user_id_key') > 0,
  'ALTER TABLE `facebook_page_connections` RENAME INDEX `facebook_page_user_links_page_id_user_id_key` TO `facebook_page_connections_page_id_user_id_key`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- B3 rename user_id index to the FK-backing name
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND COLUMN_NAME = 'user_id') = 1 AND (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND INDEX_NAME = 'facebook_page_user_links_user_id_idx') > 0 AND NOT (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND INDEX_NAME = 'facebook_page_connections_user_id_fkey') > 0,
  'ALTER TABLE `facebook_page_connections` RENAME INDEX `facebook_page_user_links_user_id_idx` TO `facebook_page_connections_user_id_fkey`',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- B4 FK page_id -> facebook_pages
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_pages') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND COLUMN_NAME = 'user_id') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND CONSTRAINT_NAME = 'facebook_page_connections_page_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `facebook_page_connections` c LEFT JOIN `facebook_pages` p ON p.`id` = c.`page_id` WHERE c.`page_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `facebook_page_connections` ADD CONSTRAINT `facebook_page_connections_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- B5 FK user_id -> users
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users') = 1 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND COLUMN_NAME = 'user_id') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_page_connections' AND CONSTRAINT_NAME = 'facebook_page_connections_user_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `facebook_page_connections` c LEFT JOIN `users` p ON p.`id` = c.`user_id` WHERE c.`user_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `facebook_page_connections` ADD CONSTRAINT `facebook_page_connections_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- ===== C. Foreign keys missing from the database =====

-- C FK facebook_tokens_user_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_tokens') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users') = 1 AND 1 = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_tokens' AND CONSTRAINT_NAME = 'facebook_tokens_user_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `facebook_tokens` c LEFT JOIN `users` p ON p.`id` = c.`user_id` WHERE c.`user_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `facebook_tokens` ADD CONSTRAINT `facebook_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- C FK user_settings_user_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_settings') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users') = 1 AND 1 = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'user_settings' AND CONSTRAINT_NAME = 'user_settings_user_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `user_settings` c LEFT JOIN `users` p ON p.`id` = c.`user_id` WHERE c.`user_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `user_settings` ADD CONSTRAINT `user_settings_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- C FK facebook_oauth_states_user_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_oauth_states') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users') = 1 AND 1 = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_oauth_states' AND CONSTRAINT_NAME = 'facebook_oauth_states_user_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `facebook_oauth_states` c LEFT JOIN `users` p ON p.`id` = c.`user_id` WHERE c.`user_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `facebook_oauth_states` ADD CONSTRAINT `facebook_oauth_states_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- C FK customers_page_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customers') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_pages') = 1 AND 1 = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'customers' AND CONSTRAINT_NAME = 'customers_page_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `customers` c LEFT JOIN `facebook_pages` p ON p.`id` = c.`page_id` WHERE c.`page_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `customers` ADD CONSTRAINT `customers_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- C FK conversations_customer_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'conversations') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customers') = 1 AND 1 = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'conversations' AND CONSTRAINT_NAME = 'conversations_customer_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `conversations` c LEFT JOIN `customers` p ON p.`id` = c.`customer_id` WHERE c.`customer_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `conversations` ADD CONSTRAINT `conversations_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- C FK conversations_page_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'conversations') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_pages') = 1 AND 1 = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'conversations' AND CONSTRAINT_NAME = 'conversations_page_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `conversations` c LEFT JOIN `facebook_pages` p ON p.`id` = c.`page_id` WHERE c.`page_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `conversations` ADD CONSTRAINT `conversations_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- C FK customer_notes_customer_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customer_notes') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customers') = 1 AND 1 = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'customer_notes' AND CONSTRAINT_NAME = 'customer_notes_customer_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `customer_notes` c LEFT JOIN `customers` p ON p.`id` = c.`customer_id` WHERE c.`customer_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `customer_notes` ADD CONSTRAINT `customer_notes_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;

-- C FK customer_notes_user_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customer_notes') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users') = 1 AND 1 = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'customer_notes' AND CONSTRAINT_NAME = 'customer_notes_user_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `customer_notes` c LEFT JOIN `users` p ON p.`id` = c.`user_id` WHERE c.`user_id` IS NOT NULL AND p.`id` IS NULL),
  'ALTER TABLE `customer_notes` ADD CONSTRAINT `customer_notes_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE reconcile_stmt FROM @stmt;
EXECUTE reconcile_stmt;
DEALLOCATE PREPARE reconcile_stmt;
