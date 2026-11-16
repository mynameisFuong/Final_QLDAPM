-- READ ONLY. Review on 127.0.0.1:3308, not another database server.
-- Repeat with the Backend stopped immediately before an approved repair.
USE `martech100_zalo_e2e`;

SELECT DATABASE() AS database_name, VERSION() AS server_version,
       @@hostname AS server_hostname, @@default_storage_engine AS default_engine;

SELECT TABLE_NAME, ENGINE, TABLE_COLLATION, DATA_LENGTH, INDEX_LENGTH
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND (TABLE_NAME LIKE 'zalo_%' OR TABLE_NAME LIKE 'crm_%')
ORDER BY TABLE_NAME;

SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('zalo_messages', 'zalo_conversations', 'zalo_tags')
ORDER BY TABLE_NAME, ORDINAL_POSITION;

SELECT TABLE_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME, DELETE_RULE, UPDATE_RULE
FROM information_schema.REFERENTIAL_CONSTRAINTS
WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME LIKE 'zalo_%'
ORDER BY TABLE_NAME, CONSTRAINT_NAME;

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

-- Each result below must be ZERO. No customer names or IDs are returned.
SELECT COUNT(*) AS tags_without_valid_owner
FROM zalo_tags t
LEFT JOIN zalo_personal_connections a ON a.id = t.account_id
LEFT JOIN users u ON u.id = a.user_id
WHERE a.id IS NULL OR u.id IS NULL;

SELECT COUNT(*) AS duplicate_tag_name_groups_per_owner
FROM (
  SELECT a.user_id, t.name
  FROM zalo_tags t JOIN zalo_personal_connections a ON a.id = t.account_id
  GROUP BY a.user_id, t.name HAVING COUNT(*) > 1
) duplicates;

SELECT COUNT(*) AS conversation_tag_links_with_different_owners
FROM zalo_conversation_tags ct
JOIN zalo_tags t ON t.id = ct.tag_id
JOIN zalo_personal_connections ta ON ta.id = t.account_id
JOIN zalo_conversations c ON c.id = ct.conversation_id
JOIN zalo_personal_connections ca ON ca.id = c.zalo_account_id
WHERE ta.user_id <> ca.user_id;

SELECT COUNT(*) AS friend_tag_links_with_different_owners
FROM zalo_friend_tags ft
JOIN zalo_tags t ON t.id = ft.tag_id
JOIN zalo_personal_connections ta ON ta.id = t.account_id
JOIN zalo_friends f ON f.id = ft.friend_id
JOIN zalo_personal_connections fa ON fa.id = f.account_id
WHERE ta.user_id <> fa.user_id;

SELECT migration_name, finished_at, rolled_back_at, applied_steps_count
FROM _prisma_migrations ORDER BY migration_name, started_at;
