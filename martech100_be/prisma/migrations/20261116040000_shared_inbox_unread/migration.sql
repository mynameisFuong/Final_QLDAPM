ALTER TABLE `conversations` ADD COLUMN `marked_unread_at` DATETIME(3) NULL;
ALTER TABLE `zalo_conversations` ADD COLUMN `marked_unread_at` DATETIME(3) NULL;

-- Preserve manual markers already stored by the Zalo account owner.
UPDATE `zalo_conversations` c
JOIN `zalo_personal_connections` a ON a.id = c.zalo_account_id
JOIN `zalo_conversation_preferences` p ON p.conversation_id = c.id AND p.user_id = a.user_id
SET c.marked_unread_at = p.updated_at
WHERE p.marked_unread = TRUE;
