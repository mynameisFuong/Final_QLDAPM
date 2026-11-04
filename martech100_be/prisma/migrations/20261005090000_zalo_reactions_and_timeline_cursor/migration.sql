-- Resume point for the websocket timeline walk, so a sync continues from
-- where the last one stopped instead of restarting at the newest message.
ALTER TABLE `zalo_personal_connections`
  ADD COLUMN `timeline_cursor_user` VARCHAR(191) NULL,
  ADD COLUMN `timeline_cursor_group` VARCHAR(191) NULL,
  ADD COLUMN `timeline_exhausted_user` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `timeline_exhausted_group` BOOLEAN NOT NULL DEFAULT false;

-- One row per (message, person) reaction.
CREATE TABLE `zalo_message_reactions` (
  `id` VARCHAR(36) NOT NULL,
  `message_id` VARCHAR(36) NOT NULL,
  `sender_id` VARCHAR(191) NOT NULL,
  `sender_name` VARCHAR(191) NULL,
  `icon` VARCHAR(191) NOT NULL,
  `is_from_self` BOOLEAN NOT NULL DEFAULT false,
  `reacted_at` DATETIME(3) NOT NULL,

  UNIQUE INDEX `zalo_message_reactions_message_id_sender_id_key`(`message_id`, `sender_id`),
  INDEX `zalo_message_reactions_message_id_idx`(`message_id`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `zalo_message_reactions`
  ADD CONSTRAINT `zalo_message_reactions_message_id_fkey`
  FOREIGN KEY (`message_id`) REFERENCES `zalo_messages`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;
