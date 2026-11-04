-- This database's default charset is latin1 (confirmed via
-- information_schema.SCHEMATA), so every CREATE TABLE here sets utf8mb4
-- explicitly — a past migration (zalo_message_reactions) relied on the
-- default and got silently created as latin1, corrupting any Vietnamese
-- sender_name; fixed here at the same time since it's the same root cause.
ALTER TABLE `zalo_message_reactions` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `zalo_tags` (
  `id` VARCHAR(36) NOT NULL,
  `account_id` VARCHAR(36) NOT NULL,
  `name` VARCHAR(60) NOT NULL,
  `color` VARCHAR(7) NOT NULL DEFAULT '#0068FF',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  UNIQUE INDEX `zalo_tags_account_id_name_key`(`account_id`, `name`),
  PRIMARY KEY (`id`)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `zalo_conversation_tags` (
  `conversation_id` VARCHAR(36) NOT NULL,
  `tag_id` VARCHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `zalo_conversation_tags_tag_id_idx`(`tag_id`),
  PRIMARY KEY (`conversation_id`, `tag_id`)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `zalo_tags`
  ADD CONSTRAINT `zalo_tags_account_id_fkey`
  FOREIGN KEY (`account_id`) REFERENCES `zalo_personal_connections`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `zalo_conversation_tags`
  ADD CONSTRAINT `zalo_conversation_tags_conversation_id_fkey`
  FOREIGN KEY (`conversation_id`) REFERENCES `zalo_conversations`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `zalo_conversation_tags`
  ADD CONSTRAINT `zalo_conversation_tags_tag_id_fkey`
  FOREIGN KEY (`tag_id`) REFERENCES `zalo_tags`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;
