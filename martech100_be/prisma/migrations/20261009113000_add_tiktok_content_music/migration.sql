ALTER TABLE `tiktok_videos`
  ADD COLUMN `music_url` TEXT NULL AFTER `play_url`,
  ADD COLUMN `music_title` VARCHAR(500) NULL AFTER `music_url`,
  ADD COLUMN `music_author` VARCHAR(255) NULL AFTER `music_title`;
