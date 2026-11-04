-- Persist inbox conversations/messages instead of calling the Facebook
-- Graph API live on every /inbox page load. `conversations` has never had
-- any writer in this codebase (no `prisma.conversation.*` call existed
-- before this migration), so it is safe to add required columns with no
-- backfill step.
--
-- `customer_id` is the upsert key (one Messenger thread per customer per
-- page) rather than Facebook's own conversation id, because the realtime
-- webhook payload never carries that id — only the polling sync (which
-- reads the `/conversations` edge) does, so `fb_conversation_id` is kept as
-- a nullable, separately-unique column instead.

-- AlterTable
ALTER TABLE `conversations`
    ADD COLUMN `fb_conversation_id` VARCHAR(191) NULL,
    ADD COLUMN `link` VARCHAR(500) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `conversations_customer_id_key` ON `conversations`(`customer_id`);

-- CreateIndex
CREATE UNIQUE INDEX `conversations_fb_conversation_id_key` ON `conversations`(`fb_conversation_id`);

-- CreateTable
CREATE TABLE `messages` (
    `id` VARCHAR(36) NOT NULL,
    `conversation_id` VARCHAR(36) NOT NULL,
    `fb_message_id` VARCHAR(191) NOT NULL,
    `sender_fb_id` VARCHAR(191) NULL,
    `sender_name` VARCHAR(191) NULL,
    `is_from_page` BOOLEAN NOT NULL DEFAULT false,
    `body` TEXT NULL,
    `sent_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `messages_fb_message_id_key`(`fb_message_id`),
    INDEX `messages_conversation_id_sent_at_idx`(`conversation_id`, `sent_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `messages` ADD CONSTRAINT `messages_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
