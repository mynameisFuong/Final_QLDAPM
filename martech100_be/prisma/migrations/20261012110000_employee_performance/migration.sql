-- CreateTable
CREATE TABLE `employee_performance_events` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `event_key` CHAR(64) NOT NULL,
    `scope_key` VARCHAR(80) NOT NULL,
    `actor_id` VARCHAR(36) NOT NULL,
    `channel` ENUM('FACEBOOK', 'ZALO') NOT NULL,
    `account_id` VARCHAR(36) NOT NULL,
    `conversation_id` VARCHAR(36) NOT NULL,
    `kind` VARCHAR(24) NOT NULL,
    `origin` VARCHAR(16) NOT NULL,
    `provider_message_id` VARCHAR(255) NULL,
    `occurred_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `employee_performance_events_event_key_key`(`event_key`),
    INDEX `performance_scope_time_actor_idx`(`scope_key`, `occurred_at`, `actor_id`),
    INDEX `performance_conversation_kind_idx`(`scope_key`, `channel`, `account_id`, `conversation_id`, `kind`, `id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
