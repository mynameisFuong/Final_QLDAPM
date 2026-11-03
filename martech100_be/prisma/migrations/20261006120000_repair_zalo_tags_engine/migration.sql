-- Repair for observed schema drift: `20261005170000_zalo_tags` created
-- `zalo_tags` and `zalo_conversation_tags` as MyISAM (this DB's default
-- storage engine at the time the migration ran), even though its
-- `ADD CONSTRAINT ... FOREIGN KEY` statements were accepted without error.
-- MyISAM has no foreign-key support, so those constraints were silently
-- never created — deleting a tag left its `zalo_conversation_tags` rows
-- behind instead of cascading, and Prisma's relation loader then threw
-- "Field tag is required to return data, got `null` instead" the next time
-- any conversation carrying one of those orphaned rows was read.

-- Drop rows that should already have been cascade-deleted, before the FKs
-- below can be added (a dangling tag_id/conversation_id would reject them).
DELETE ct FROM `zalo_conversation_tags` ct
  LEFT JOIN `zalo_tags` t ON t.id = ct.tag_id
  WHERE t.id IS NULL;

DELETE ct FROM `zalo_conversation_tags` ct
  LEFT JOIN `zalo_conversations` c ON c.id = ct.conversation_id
  WHERE c.id IS NULL;

-- A tag whose owning nick (`account_id`) is gone is the same drift, one
-- level up: the nick's removal should have cascaded onto its tags too.
DELETE ct FROM `zalo_conversation_tags` ct
  JOIN `zalo_tags` t ON t.id = ct.tag_id
  LEFT JOIN `zalo_personal_connections` a ON a.id = t.account_id
  WHERE a.id IS NULL;

DELETE t FROM `zalo_tags` t
  LEFT JOIN `zalo_personal_connections` a ON a.id = t.account_id
  WHERE a.id IS NULL;

ALTER TABLE `zalo_tags` ENGINE=InnoDB;
ALTER TABLE `zalo_conversation_tags` ENGINE=InnoDB;

-- On an environment whose default storage engine was already InnoDB when
-- `20261005170000_zalo_tags` ran (a fresh shadow DB, or a dev DB configured
-- that way), the FK clauses in that migration were NOT silently ignored —
-- they actually created these constraints. Guard each ADD CONSTRAINT so
-- this repair stays a no-op there instead of failing on a duplicate name.
SET @stmt = IF(
  NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zalo_tags' AND CONSTRAINT_NAME = 'zalo_tags_account_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'),
  'ALTER TABLE `zalo_tags` ADD CONSTRAINT `zalo_tags_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `zalo_personal_connections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE repair_stmt FROM @stmt;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @stmt = IF(
  NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zalo_conversation_tags' AND CONSTRAINT_NAME = 'zalo_conversation_tags_conversation_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'),
  'ALTER TABLE `zalo_conversation_tags` ADD CONSTRAINT `zalo_conversation_tags_conversation_id_fkey` FOREIGN KEY (`conversation_id`) REFERENCES `zalo_conversations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE repair_stmt FROM @stmt;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @stmt = IF(
  NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'zalo_conversation_tags' AND CONSTRAINT_NAME = 'zalo_conversation_tags_tag_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'),
  'ALTER TABLE `zalo_conversation_tags` ADD CONSTRAINT `zalo_conversation_tags_tag_id_fkey` FOREIGN KEY (`tag_id`) REFERENCES `zalo_tags`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE repair_stmt FROM @stmt;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
