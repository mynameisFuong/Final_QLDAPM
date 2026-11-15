-- READ ONLY. Run only after an explicitly approved repair, before restarting Backend.
USE `martech100_zalo_e2e`;

SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND (
  (TABLE_NAME = 'zalo_conversations' AND COLUMN_NAME IN ('peer_seen_message_id', 'peer_seen_at'))
  OR (TABLE_NAME = 'zalo_messages' AND COLUMN_NAME IN ('deleted_at', 'mentions'))
  OR (TABLE_NAME = 'zalo_tags' AND COLUMN_NAME IN ('user_id', 'account_id')))
ORDER BY TABLE_NAME, COLUMN_NAME;

SELECT COUNT(*) AS invalid_tag_owner_rows
FROM zalo_tags t
LEFT JOIN users u ON u.id = t.user_id
LEFT JOIN zalo_personal_connections a ON a.id = t.account_id
WHERE u.id IS NULL OR (t.account_id IS NOT NULL AND
  (a.id IS NULL OR t.user_id <> a.user_id));

SELECT COUNT(*) AS cross_owner_conversation_tags
FROM zalo_conversation_tags ct
JOIN zalo_tags t ON t.id = ct.tag_id
JOIN zalo_conversations c ON c.id = ct.conversation_id
JOIN zalo_personal_connections a ON a.id = c.zalo_account_id
WHERE t.user_id <> a.user_id;

SELECT COUNT(*) AS cross_owner_friend_tags
FROM zalo_friend_tags ft
JOIN zalo_tags t ON t.id = ft.tag_id
JOIN zalo_friends f ON f.id = ft.friend_id
JOIN zalo_personal_connections a ON a.id = f.account_id
WHERE t.user_id <> a.user_id;

SELECT 'zalo_conversations' AS table_name, COUNT(*) AS rows_count FROM zalo_conversations
UNION ALL SELECT 'zalo_messages', COUNT(*) FROM zalo_messages
UNION ALL SELECT 'zalo_friends', COUNT(*) FROM zalo_friends
UNION ALL SELECT 'zalo_tags', COUNT(*) FROM zalo_tags
UNION ALL SELECT 'zalo_friend_tags', COUNT(*) FROM zalo_friend_tags
UNION ALL SELECT 'zalo_conversation_tags', COUNT(*) FROM zalo_conversation_tags
UNION ALL SELECT 'zalo_message_receipts', COUNT(*) FROM zalo_message_receipts
UNION ALL SELECT 'zalo_conversation_preferences', COUNT(*) FROM zalo_conversation_preferences
UNION ALL SELECT 'crm_profiles', COUNT(*) FROM crm_profiles
UNION ALL SELECT 'crm_identities', COUNT(*) FROM crm_identities
UNION ALL SELECT 'crm_tags', COUNT(*) FROM crm_tags
UNION ALL SELECT 'crm_profile_tags', COUNT(*) FROM crm_profile_tags
UNION ALL SELECT 'crm_activities', COUNT(*) FROM crm_activities;

-- New state has no historical evidence: initial NULL/empty is intentional.
SELECT COUNT(*) AS seen_by_rows FROM zalo_conversation_seen_by;
SELECT COUNT(*) AS messages_with_new_state
FROM zalo_messages WHERE deleted_at IS NOT NULL OR mentions IS NOT NULL;
SELECT COUNT(*) AS conversations_with_new_state
FROM zalo_conversations WHERE peer_seen_message_id IS NOT NULL OR peer_seen_at IS NOT NULL;

SHOW CREATE TABLE zalo_tags;
SHOW CREATE TABLE zalo_conversation_seen_by;

-- Before resuming automatic listeners, compare the verified backup's old
-- columns/IDs/links against the repaired DB. Counts alone do not prove preservation.
-- After restarting, test authenticated GET friends, conversations, messages and tags,
-- and tag create/update with authorized test data under a separate approval.
