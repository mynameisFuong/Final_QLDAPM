ALTER TABLE `zalo_messages`
  ADD COLUMN `hidden_for_self_at` DATETIME(3) NULL;

CREATE TABLE `zalo_message_pins` (
  `id` VARCHAR(36) NOT NULL,
  `owner_id` VARCHAR(36) NOT NULL,
  `message_id` VARCHAR(36) NOT NULL,
  `pinned_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `zalo_message_pins_owner_id_message_id_key` (`owner_id`, `message_id`),
  INDEX `zalo_message_pins_owner_id_pinned_at_idx` (`owner_id`, `pinned_at`),
  PRIMARY KEY (`id`),
  CONSTRAINT `zalo_message_pins_message_id_fkey`
    FOREIGN KEY (`message_id`) REFERENCES `zalo_messages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;
