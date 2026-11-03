ALTER TABLE `zalo_bulk_campaigns`
  ADD COLUMN `next_lookup_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ADD COLUMN `backoff_level` INT NOT NULL DEFAULT 0,
  ADD COLUMN `last_error_code` VARCHAR(80) NULL;

UPDATE `zalo_bulk_campaigns` SET `next_lookup_at` = `next_action_at`;
