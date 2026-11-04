ALTER TABLE `tiktok_accounts`
  ADD COLUMN `connection_type` ENUM('OAUTH', 'PUBLIC_CRAWL') NOT NULL DEFAULT 'OAUTH' AFTER `avatar_url`,
  ADD COLUMN `public_username` VARCHAR(64) NULL AFTER `connection_type`,
  ADD COLUMN `public_channel_url` TEXT NULL AFTER `public_username`,
  MODIFY `access_token` TEXT NULL,
  MODIFY `refresh_token` TEXT NULL,
  MODIFY `access_expires_at` DATETIME(3) NULL,
  MODIFY `refresh_expires_at` DATETIME(3) NULL;

CREATE INDEX `tiktok_accounts_connection_type_public_username_idx`
  ON `tiktok_accounts` (`connection_type`, `public_username`);
