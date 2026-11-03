-- Per-member "đã xem" state for GROUP Zalo conversations — `peer_seen_message_id`
-- on `zalo_conversations` only has room for one person, which group chats need
-- one row per member for.
-- CreateTable
CREATE TABLE `zalo_conversation_seen_by` (
    `id` VARCHAR(36) NOT NULL,
    `conversation_id` VARCHAR(36) NOT NULL,
    `member_id` VARCHAR(191) NOT NULL,
    `member_name` VARCHAR(191) NULL,
    `avatar_url` TEXT NULL,
    `seen_message_id` VARCHAR(191) NOT NULL,
    `seen_at` DATETIME(3) NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `zalo_conversation_seen_by_conversation_id_member_id_key`(`conversation_id`, `member_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `zalo_conversation_seen_by` ADD CONSTRAINT `zalo_conversation_seen_by_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `zalo_conversations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
