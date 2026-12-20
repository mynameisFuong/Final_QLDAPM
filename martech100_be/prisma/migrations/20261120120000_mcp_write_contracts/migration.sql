CREATE TABLE `facebook_send_attempts` (
  `org_id` VARCHAR(36) NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `request_id` VARCHAR(36) NOT NULL,
  `page_id` VARCHAR(191) NOT NULL,
  `fingerprint` CHAR(64) NOT NULL,
  `status` VARCHAR(20) NOT NULL,
  `result` JSON NULL,
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`user_id`, `request_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `zalo_bulk_approvals` (
  `id` VARCHAR(36) NOT NULL,
  `campaign_id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `org_id` VARCHAR(36) NOT NULL,
  `action` VARCHAR(12) NOT NULL,
  `snapshot` CHAR(64) NOT NULL,
  `scheduled_at` DATETIME(3) NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `consumed_at` DATETIME(3) NULL,
  INDEX `zalo_bulk_approvals_campaign_id_idx` (`campaign_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `mcp_organization_sources` (
  `org_id` VARCHAR(36) NOT NULL,
  `kind` VARCHAR(20) NOT NULL,
  `source_id` VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
  UNIQUE INDEX `mcp_organization_sources_kind_source_id_key` (`kind`, `source_id`),
  PRIMARY KEY (`org_id`, `kind`, `source_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;
