-- Additive only. Records what has already been synced so a later sync can do
-- less work: a thread whose history has never been pulled gets a deep first
-- fetch, while one already synced only needs a small delta.
--
-- Deliberately NOT a pagination cursor: Zalo's `api/group/history` accepts
-- only a message count, so a resume token would be unusable.

-- AlterTable
ALTER TABLE `zalo_conversations` ADD COLUMN `history_synced_at` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `zalo_personal_connections` ADD COLUMN `last_synced_at` DATETIME(3) NULL;
