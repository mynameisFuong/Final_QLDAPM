-- Remove rows whose owner no longer exists, then add the missing user foreign keys.
--
-- user_settings.user_id and facebook_oauth_states.user_id are declared in
-- schema.prisma as relations to users(id) with ON DELETE CASCADE
-- ON UPDATE CASCADE, but the foreign keys were never created in databases
-- that predate them. Each table held exactly one row pointing at a user that
-- had already been deleted (a cascade that never ran). Those rows can never be
-- read again, and they block the foreign key, so they are deleted here.
--
-- Safety:
--   * only rows with NO matching users.id are deleted (anti-join); rows of
--     existing users are never touched;
--   * the DELETE runs only while the foreign key is still missing, and only if
--     the users table is not empty (so an unexpectedly empty users table can
--     never cause a mass delete);
--   * the foreign key is created only when it does not exist yet, so re-running
--     the file by hand is harmless;
--   * MariaDB/MySQL DDL commits implicitly, so a single transaction around
--     DELETE + ALTER is not possible; the DELETE is its own atomic statement.

-- ===== user_settings =====

-- delete orphan user_settings rows (user no longer exists)
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_settings') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'user_settings' AND CONSTRAINT_NAME = 'user_settings_user_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND (SELECT COUNT(*) FROM `users`) > 0,
  'DELETE c FROM `user_settings` AS c LEFT JOIN `users` AS u ON u.`id` = c.`user_id` WHERE u.`id` IS NULL',
  'DO 0');
PREPARE orphan_stmt FROM @stmt;
EXECUTE orphan_stmt;
DEALLOCATE PREPARE orphan_stmt;

-- add user_settings_user_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_settings') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'user_settings' AND CONSTRAINT_NAME = 'user_settings_user_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `user_settings` c LEFT JOIN `users` u ON u.`id` = c.`user_id` WHERE c.`user_id` IS NOT NULL AND u.`id` IS NULL),
  'ALTER TABLE `user_settings` ADD CONSTRAINT `user_settings_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE orphan_stmt FROM @stmt;
EXECUTE orphan_stmt;
DEALLOCATE PREPARE orphan_stmt;

-- ===== facebook_oauth_states =====

-- delete orphan facebook_oauth_states rows (user no longer exists)
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_oauth_states') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_oauth_states' AND CONSTRAINT_NAME = 'facebook_oauth_states_user_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND (SELECT COUNT(*) FROM `users`) > 0,
  'DELETE c FROM `facebook_oauth_states` AS c LEFT JOIN `users` AS u ON u.`id` = c.`user_id` WHERE u.`id` IS NULL',
  'DO 0');
PREPARE orphan_stmt FROM @stmt;
EXECUTE orphan_stmt;
DEALLOCATE PREPARE orphan_stmt;

-- add facebook_oauth_states_user_id_fkey
SET @stmt = IF((SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_oauth_states') = 1 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users') = 1 AND NOT (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'facebook_oauth_states' AND CONSTRAINT_NAME = 'facebook_oauth_states_user_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 1 AND NOT EXISTS (SELECT 1 FROM `facebook_oauth_states` c LEFT JOIN `users` u ON u.`id` = c.`user_id` WHERE c.`user_id` IS NOT NULL AND u.`id` IS NULL),
  'ALTER TABLE `facebook_oauth_states` ADD CONSTRAINT `facebook_oauth_states_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'DO 0');
PREPARE orphan_stmt FROM @stmt;
EXECUTE orphan_stmt;
DEALLOCATE PREPARE orphan_stmt;
