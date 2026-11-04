-- Repair for `20261021120000_youtube_webhook_comment_observation`: on a
-- database whose default storage engine is MyISAM, that migration created
-- `youtube_comment_watches` (as MyISAM) and then failed with "Specified
-- key was too long; max key length is 1000 bytes" while creating
-- `youtube_observed_comments` — its `id` (VARCHAR(256), utf8mb4) needs up
-- to 1024 bytes for the primary key, over MyISAM's hard 1000-byte cap but
-- under InnoDB's 3072-byte one with DYNAMIC rows. Neither table's FK was
-- created. Same root cause as `20261006120000_repair_zalo_tags_engine` and
-- `20261012150000_repair_zalo_c1_state_myisam`.
--
-- Safe to run even where the original migration already completed in full
-- (e.g. a database whose default engine was already InnoDB): the ENGINE
-- statement is a harmless no-op rebuild there, `CREATE TABLE IF NOT
-- EXISTS` skips a table that already exists, and the FK adds are guarded
-- against a duplicate name, same as the two precedents above.

-- `youtube_videos` itself was created without an explicit ENGINE (same gap
-- as the two new tables below), so on this database it may be MyISAM too —
-- an InnoDB foreign key can never reference a MyISAM table, so both sides
-- must be InnoDB before the FK adds further down.
ALTER TABLE `youtube_videos` ENGINE=InnoDB;
ALTER TABLE `youtube_comment_watches` ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `youtube_observed_comments` (
    `id` VARCHAR(256) NOT NULL,
    `video_id` VARCHAR(32) NOT NULL,
    `first_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `youtube_observed_comments_video_id_idx`(`video_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

SET @stmt = IF(
  NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'youtube_comment_watches' AND CONSTRAINT_NAME = 'youtube_comment_watches_video_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'),
  'ALTER TABLE `youtube_comment_watches` ADD CONSTRAINT `youtube_comment_watches_video_id_fkey` FOREIGN KEY (`video_id`) REFERENCES `youtube_videos`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE repair_stmt FROM @stmt;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @stmt = IF(
  NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'youtube_observed_comments' AND CONSTRAINT_NAME = 'youtube_observed_comments_video_id_fkey' AND CONSTRAINT_TYPE = 'FOREIGN KEY'),
  'ALTER TABLE `youtube_observed_comments` ADD CONSTRAINT `youtube_observed_comments_video_id_fkey` FOREIGN KEY (`video_id`) REFERENCES `youtube_videos`(`id`) ON DELETE CASCADE ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE repair_stmt FROM @stmt;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
