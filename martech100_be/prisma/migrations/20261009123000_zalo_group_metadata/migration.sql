-- Additive cache fields for Zalo group metadata. Existing conversations,
-- messages and sessions are not rewritten or removed.
ALTER TABLE `zalo_conversations`
  ADD COLUMN `group_member_count` INTEGER NULL,
  ADD COLUMN `group_metadata_synced_at` DATETIME(3) NULL;
