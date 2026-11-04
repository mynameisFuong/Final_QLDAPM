CREATE TABLE `zalo_bulk_assets` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `sha256` CHAR(64) NOT NULL,
  `content_type` VARCHAR(32) NOT NULL,
  `filename` VARCHAR(80) NOT NULL,
  `size` INT NOT NULL,
  `width` INT NULL,
  `height` INT NULL,
  `data` LONGBLOB NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `zalo_bulk_assets_user_id_sha256_key` (`user_id`, `sha256`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

ALTER TABLE `zalo_bulk_messages`
  ADD COLUMN `kind` VARCHAR(8) NOT NULL DEFAULT 'TEXT' AFTER `source_column`,
  ADD COLUMN `asset_id` VARCHAR(36) NULL AFTER `content`,
  ADD INDEX `zalo_bulk_messages_asset_id_idx` (`asset_id`),
  ADD CONSTRAINT `zalo_bulk_messages_asset_id_fkey` FOREIGN KEY (`asset_id`) REFERENCES `zalo_bulk_assets` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
