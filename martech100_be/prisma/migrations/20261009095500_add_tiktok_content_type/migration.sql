ALTER TABLE `tiktok_videos`
  ADD COLUMN `content_type` VARCHAR(16) NOT NULL DEFAULT 'VIDEO',
  ADD COLUMN `image_urls` JSON NULL;
