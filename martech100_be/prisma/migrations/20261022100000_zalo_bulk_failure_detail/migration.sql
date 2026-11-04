ALTER TABLE `zalo_bulk_recipients`
  ADD COLUMN `error_detail` VARCHAR(255) NULL,
  ADD COLUMN `lookup_attempts` INT NOT NULL DEFAULT 0;

ALTER TABLE `zalo_bulk_messages`
  ADD COLUMN `error_detail` VARCHAR(255) NULL;
