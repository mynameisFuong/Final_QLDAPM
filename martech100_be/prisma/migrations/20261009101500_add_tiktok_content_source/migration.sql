ALTER TABLE `tiktok_videos`
  ADD COLUMN `source_type` VARCHAR(16) NOT NULL DEFAULT 'POST';

CREATE INDEX `tiktok_videos_account_id_source_type_published_at_idx`
  ON `tiktok_videos`(`account_id`, `source_type`, `published_at`);
