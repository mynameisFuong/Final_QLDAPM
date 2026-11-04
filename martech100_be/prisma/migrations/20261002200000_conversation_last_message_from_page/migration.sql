-- Tracks who sent a conversation's last message, so "unanswered" (customer
-- waiting on a reply) is a plain WHERE instead of re-reading every thread's
-- message list.

-- AlterTable
ALTER TABLE `conversations`
    ADD COLUMN `last_message_from_page` BOOLEAN NOT NULL DEFAULT false;
