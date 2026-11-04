CREATE TABLE `youtube_oauth_states` (
  `id` VARCHAR(36) NOT NULL,
  `state_hash` VARCHAR(64) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `code_verifier_encrypted` TEXT NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `youtube_oauth_states_state_hash_key` (`state_hash`),
  INDEX `youtube_oauth_states_user_id_idx` (`user_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `youtube_oauth_states` ADD CONSTRAINT `youtube_oauth_states_user_id_fkey`
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
