-- Repair for the same default-storage-engine-is-MyISAM drift as
-- `20261027100000_repair_youtube_comment_observation_myisam`, affecting
-- three more tables from `20261005160000_youtube_foundation` and
-- `20261007100000_youtube_analytics_daily`.
--
-- `youtube_channels`, `youtube_videos`, `youtube_connections` and
-- `youtube_channel_analytics_daily` were all created without an explicit
-- ENGINE, same gap as the comment-observation tables. Unlike that
-- migration (which hit MyISAM's 1000-byte key-length cap and errored
-- outright), these tables' primary keys are short enough that `CREATE
-- TABLE` on MyISAM never errored — it just silently succeeded as MyISAM.
-- The `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY` statements that
-- followed in the same migrations then silently did nothing (MySQL/MariaDB
-- drops an FK clause on a MyISAM table without raising an error, same
-- drift documented in `20261006120000_repair_zalo_tags_engine` and
-- `20261012150000_repair_zalo_c1_state_myisam`) — so both migrations have
-- been recorded as fully applied for a long time while 4 FK constraints
-- were never actually created.
--
-- This migration only recovers the 3 FKs between tables that can both be
-- InnoDB (`youtube_videos`/`youtube_connections`/`youtube_channel_analytics_daily`
-- → `youtube_channels`). It deliberately leaves
-- `youtube_connections_user_id_fkey` and `youtube_oauth_states_user_id_fkey`
-- (→ `users`) alone: `users` is a legacy MyISAM table (see schema.prisma),
-- so an InnoDB FK to it can never be created — same reason the rest of the
-- codebase enforces that reference at the application layer instead of a
-- DB-level FK.
--
-- Safe to run on an environment where these FKs already exist (e.g. one
-- whose default engine was already InnoDB): the ENGINE statement is a
-- harmless no-op rebuild, and every FK add is guarded against a duplicate
-- name, same pattern as the three precedents above.

ALTER TABLE `youtube_channels` ENGINE=InnoDB;
ALTER TABLE `youtube_connections` ENGINE=InnoDB;
ALTER TABLE `youtube_channel_analytics_daily` ENGINE=InnoDB;
-- `youtube_videos` was already converted by `20261027100000_...myisam`, but
-- repeating it here is a harmless no-op if so and keeps this migration
-- correct standalone (e.g. applied to a database that never ran that one).
ALTER TABLE `youtube_videos` ENGINE=InnoDB;

SET @stmt = IF(
  NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'youtube_videos' AND CONSTRAINT_NAME = 'youtube_videos_channel_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'),
  'ALTER TABLE `youtube_videos` ADD CONSTRAINT `youtube_videos_channel_id_fkey` FOREIGN KEY (`channel_id`) REFERENCES `youtube_channels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE repair_stmt FROM @stmt;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @stmt = IF(
  NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'youtube_connections' AND CONSTRAINT_NAME = 'youtube_connections_channel_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'),
  'ALTER TABLE `youtube_connections` ADD CONSTRAINT `youtube_connections_channel_id_fkey` FOREIGN KEY (`channel_id`) REFERENCES `youtube_channels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE repair_stmt FROM @stmt;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @stmt = IF(
  NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'youtube_channel_analytics_daily' AND CONSTRAINT_NAME = 'youtube_channel_analytics_daily_channel_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'),
  'ALTER TABLE `youtube_channel_analytics_daily` ADD CONSTRAINT `youtube_channel_analytics_daily_channel_id_fkey` FOREIGN KEY (`channel_id`) REFERENCES `youtube_channels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE repair_stmt FROM @stmt;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
