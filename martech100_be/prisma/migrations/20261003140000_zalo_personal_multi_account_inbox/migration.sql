-- Lets one platform user link several Zalo personal accounts ("nick"), and
-- stores the chat threads/messages the live zca-js listener delivers.
--
-- The unique index on user_id is dropped: a user may now hold many rows, one
-- per nick. external_user_id keeps its unique index, which is what still
-- prevents the same nick from running two concurrent sessions.
DROP INDEX `zalo_personal_connections_user_id_key` ON `zalo_personal_connections`;

-- CreateIndex
CREATE INDEX `zalo_personal_connections_user_id_idx` ON `zalo_personal_connections`(`user_id`);

-- CreateTable
CREATE TABLE `zalo_conversations` (
    `id` VARCHAR(36) NOT NULL,
    `zalo_account_id` VARCHAR(36) NOT NULL,
    `thread_id` VARCHAR(191) NOT NULL,
    `thread_type` ENUM('USER', 'GROUP') NOT NULL DEFAULT 'USER',
    `display_name` VARCHAR(191) NULL,
    `avatar_url` TEXT NULL,
    `last_message` TEXT NULL,
    `last_message_from_self` BOOLEAN NOT NULL DEFAULT false,
    `last_message_at` DATETIME(3) NULL,
    `unread_count` INTEGER NOT NULL DEFAULT 0,
    `pinned_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `zalo_conversations_zalo_account_id_thread_id_key`(`zalo_account_id`, `thread_id`),
    INDEX `zalo_conversations_zalo_account_id_last_message_at_idx`(`zalo_account_id`, `last_message_at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `zalo_messages` (
    `id` VARCHAR(36) NOT NULL,
    `conversation_id` VARCHAR(36) NOT NULL,
    `zalo_message_id` VARCHAR(191) NOT NULL,
    `sender_id` VARCHAR(191) NULL,
    `sender_name` VARCHAR(191) NULL,
    `is_from_self` BOOLEAN NOT NULL DEFAULT false,
    `message_type` VARCHAR(191) NULL,
    `body` TEXT NULL,
    `attachment` JSON NULL,
    `sent_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `zalo_messages_conversation_id_zalo_message_id_key`(`conversation_id`, `zalo_message_id`),
    INDEX `zalo_messages_conversation_id_sent_at_idx`(`conversation_id`, `sent_at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `zalo_conversations` ADD CONSTRAINT `zalo_conversations_zalo_account_id_fkey` FOREIGN KEY (`zalo_account_id`) REFERENCES `zalo_personal_connections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `zalo_messages` ADD CONSTRAINT `zalo_messages_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `zalo_conversations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
