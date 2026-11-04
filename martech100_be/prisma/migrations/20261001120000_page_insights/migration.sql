-- Facebook Page Insights: marketing KPI storage.
--
-- `page_insight_metrics` keeps raw Graph API datapoints (one row per metric /
-- period / end_time) so a newly added metric never needs a migration. The
-- other tables are the derived reporting layer the dashboard APIs read, each
-- with an `extras` JSON column for metrics that have no dedicated column yet.

-- CreateTable
CREATE TABLE `page_insight_metrics` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `metric` VARCHAR(120) NOT NULL,
    `period` ENUM('day', 'week', 'days_28', 'month', 'lifetime', 'total_over_range') NOT NULL DEFAULT 'day',
    `end_time` DATETIME(3) NOT NULL,
    `value` DOUBLE NOT NULL DEFAULT 0,
    `breakdown` JSON NULL,
    `synced_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `page_insight_metrics_page_id_end_time_idx`(`page_id`, `end_time`),
    UNIQUE INDEX `page_insight_metrics_page_id_metric_period_end_time_key`(`page_id`, `metric`, `period`, `end_time`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `page_insight_daily` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `reach` INTEGER NOT NULL DEFAULT 0,
    `reach_organic` INTEGER NOT NULL DEFAULT 0,
    `reach_paid` INTEGER NOT NULL DEFAULT 0,
    `reach_viral` INTEGER NOT NULL DEFAULT 0,
    `impressions` INTEGER NOT NULL DEFAULT 0,
    `impressions_organic` INTEGER NOT NULL DEFAULT 0,
    `impressions_paid` INTEGER NOT NULL DEFAULT 0,
    `impressions_viral` INTEGER NOT NULL DEFAULT 0,
    `follows_gross` INTEGER NOT NULL DEFAULT 0,
    `follows_unique` INTEGER NOT NULL DEFAULT 0,
    `unfollows` INTEGER NOT NULL DEFAULT 0,
    `net_follower_growth` INTEGER NOT NULL DEFAULT 0,
    `total_followers` INTEGER NULL,
    `engagements` INTEGER NOT NULL DEFAULT 0,
    `reactions` INTEGER NOT NULL DEFAULT 0,
    `comments` INTEGER NOT NULL DEFAULT 0,
    `shares` INTEGER NOT NULL DEFAULT 0,
    `post_clicks` INTEGER NOT NULL DEFAULT 0,
    `engagement_rate` DOUBLE NOT NULL DEFAULT 0,
    `engagement_rate_basis` VARCHAR(20) NOT NULL DEFAULT 'reach',
    `negative_feedback` INTEGER NOT NULL DEFAULT 0,
    `negative_feedback_unique` INTEGER NOT NULL DEFAULT 0,
    `negative_feedback_by_type` JSON NULL,
    `video_views` INTEGER NOT NULL DEFAULT 0,
    `video_views_3s` INTEGER NOT NULL DEFAULT 0,
    `video_views_10s` INTEGER NOT NULL DEFAULT 0,
    `video_views_complete` INTEGER NOT NULL DEFAULT 0,
    `video_view_time_sec` INTEGER NOT NULL DEFAULT 0,
    `avg_video_watch_sec` DOUBLE NOT NULL DEFAULT 0,
    `new_conversations` INTEGER NOT NULL DEFAULT 0,
    `new_messages` INTEGER NOT NULL DEFAULT 0,
    `link_clicks` INTEGER NOT NULL DEFAULT 0,
    `ctr` DOUBLE NOT NULL DEFAULT 0,
    `cta_clicks` INTEGER NOT NULL DEFAULT 0,
    `extras` JSON NULL,
    `synced_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `page_insight_daily_page_id_date_key`(`page_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `page_post_insights` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(100) NOT NULL,
    `message` TEXT NULL,
    `permalink` VARCHAR(500) NULL,
    `media_type` VARCHAR(40) NULL,
    `published_at` DATETIME(3) NOT NULL,
    `reach` INTEGER NOT NULL DEFAULT 0,
    `impressions` INTEGER NOT NULL DEFAULT 0,
    `impressions_organic` INTEGER NOT NULL DEFAULT 0,
    `impressions_paid` INTEGER NOT NULL DEFAULT 0,
    `impressions_viral` INTEGER NOT NULL DEFAULT 0,
    `reactions` INTEGER NOT NULL DEFAULT 0,
    `comments` INTEGER NOT NULL DEFAULT 0,
    `shares` INTEGER NOT NULL DEFAULT 0,
    `clicks` INTEGER NOT NULL DEFAULT 0,
    `link_clicks` INTEGER NOT NULL DEFAULT 0,
    `photo_views` INTEGER NOT NULL DEFAULT 0,
    `other_clicks` INTEGER NOT NULL DEFAULT 0,
    `reactions_by_type` JSON NULL,
    `clicks_by_type` JSON NULL,
    `engagements` INTEGER NOT NULL DEFAULT 0,
    `engagement_rate` DOUBLE NOT NULL DEFAULT 0,
    `ctr` DOUBLE NOT NULL DEFAULT 0,
    `negative_feedback` INTEGER NOT NULL DEFAULT 0,
    `negative_feedback_unique` INTEGER NOT NULL DEFAULT 0,
    `negative_feedback_by_type` JSON NULL,
    `is_video` BOOLEAN NOT NULL DEFAULT false,
    `video_views` INTEGER NOT NULL DEFAULT 0,
    `video_views_3s` INTEGER NOT NULL DEFAULT 0,
    `video_views_10s` INTEGER NOT NULL DEFAULT 0,
    `video_views_complete` INTEGER NOT NULL DEFAULT 0,
    `video_view_time_sec` INTEGER NOT NULL DEFAULT 0,
    `avg_video_watch_sec` DOUBLE NOT NULL DEFAULT 0,
    `video_length_sec` DOUBLE NULL,
    `video_retention_rate` DOUBLE NULL,
    `extras` JSON NULL,
    `synced_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `page_post_insights_page_id_published_at_idx`(`page_id`, `published_at`),
    INDEX `page_post_insights_page_id_engagements_idx`(`page_id`, `engagements`),
    UNIQUE INDEX `page_post_insights_page_id_post_id_key`(`page_id`, `post_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `page_video_insights` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `video_id` VARCHAR(100) NOT NULL,
    `post_id` VARCHAR(100) NULL,
    `title` VARCHAR(500) NULL,
    `permalink` VARCHAR(500) NULL,
    `published_at` DATETIME(3) NOT NULL,
    `length_sec` DOUBLE NULL,
    `views` INTEGER NOT NULL DEFAULT 0,
    `views_3s` INTEGER NOT NULL DEFAULT 0,
    `views_10s` INTEGER NOT NULL DEFAULT 0,
    `views_30s` INTEGER NOT NULL DEFAULT 0,
    `views_complete` INTEGER NOT NULL DEFAULT 0,
    `views_organic` INTEGER NOT NULL DEFAULT 0,
    `views_paid` INTEGER NOT NULL DEFAULT 0,
    `views_unique` INTEGER NOT NULL DEFAULT 0,
    `view_time_sec` INTEGER NOT NULL DEFAULT 0,
    `avg_watch_sec` DOUBLE NOT NULL DEFAULT 0,
    `retention_rate` DOUBLE NULL,
    `completion_rate` DOUBLE NULL,
    `retention_curve` JSON NULL,
    `extras` JSON NULL,
    `synced_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `page_video_insights_page_id_published_at_idx`(`page_id`, `published_at`),
    UNIQUE INDEX `page_video_insights_page_id_video_id_key`(`page_id`, `video_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `facebook_ad_accounts` (
    `id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `ad_account_id` VARCHAR(50) NOT NULL,
    `name` VARCHAR(255) NULL,
    `currency` VARCHAR(10) NULL,
    `account_status` INTEGER NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `facebook_ad_accounts_user_id_ad_account_id_key`(`user_id`, `ad_account_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `page_ads_insights` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `ad_account_id` VARCHAR(50) NOT NULL,
    `date` DATE NOT NULL,
    `currency` VARCHAR(10) NOT NULL DEFAULT '',
    `spend` DOUBLE NOT NULL DEFAULT 0,
    `impressions` INTEGER NOT NULL DEFAULT 0,
    `reach` INTEGER NOT NULL DEFAULT 0,
    `clicks` INTEGER NOT NULL DEFAULT 0,
    `link_clicks` INTEGER NOT NULL DEFAULT 0,
    `cpc` DOUBLE NOT NULL DEFAULT 0,
    `cpm` DOUBLE NOT NULL DEFAULT 0,
    `ctr` DOUBLE NOT NULL DEFAULT 0,
    `messaging_conversations_started` INTEGER NOT NULL DEFAULT 0,
    `cost_per_message` DOUBLE NOT NULL DEFAULT 0,
    `actions` JSON NULL,
    `extras` JSON NULL,
    `synced_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `page_ads_insights_page_id_date_idx`(`page_id`, `date`),
    UNIQUE INDEX `page_ads_insights_page_id_ad_account_id_date_key`(`page_id`, `ad_account_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `insight_sync_logs` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NULL,
    `scope` ENUM('DAILY', 'POSTS', 'VIDEOS', 'CONVERSATIONS', 'ADS') NOT NULL,
    `status` ENUM('SUCCESS', 'PARTIAL', 'FAILED') NOT NULL,
    `since` DATETIME(3) NULL,
    `until` DATETIME(3) NULL,
    `records_written` INTEGER NOT NULL DEFAULT 0,
    `skipped_metrics` JSON NULL,
    `message` TEXT NULL,
    `started_at` DATETIME(3) NOT NULL,
    `finished_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `duration_ms` INTEGER NOT NULL DEFAULT 0,

    INDEX `insight_sync_logs_page_id_scope_started_at_idx`(`page_id`, `scope`, `started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `page_insight_metrics` ADD CONSTRAINT `page_insight_metrics_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `page_insight_daily` ADD CONSTRAINT `page_insight_daily_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `page_post_insights` ADD CONSTRAINT `page_post_insights_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `page_video_insights` ADD CONSTRAINT `page_video_insights_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `facebook_ad_accounts` ADD CONSTRAINT `facebook_ad_accounts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `page_ads_insights` ADD CONSTRAINT `page_ads_insights_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `insight_sync_logs` ADD CONSTRAINT `insight_sync_logs_page_id_fkey` FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
