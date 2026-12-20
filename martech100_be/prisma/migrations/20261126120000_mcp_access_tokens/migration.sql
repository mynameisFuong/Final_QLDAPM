CREATE TABLE `mcp_access_tokens` (
  `id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `org_id` VARCHAR(36) NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `scopes` VARCHAR(500) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `revoked_at` DATETIME(3) NULL,
  UNIQUE INDEX `mcp_access_tokens_token_hash_key` (`token_hash`),
  INDEX `mcp_access_tokens_user_id_idx` (`user_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;
