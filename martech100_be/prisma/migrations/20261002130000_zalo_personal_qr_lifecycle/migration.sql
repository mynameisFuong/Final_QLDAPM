-- Add persistent QR challenge metadata and the complete Zalo Personal lifecycle.
-- Existing CONNECTED/DISCONNECTED values remain valid. No rows are dropped.
ALTER TABLE `zalo_personal_connections`
    MODIFY `status` ENUM(
        'DISCONNECTED',
        'CONNECTING',
        'WAITING_FOR_QR_SCAN',
        'CONNECTED',
        'RECONNECTING',
        'EXPIRED',
        'ERROR'
    ) NOT NULL DEFAULT 'DISCONNECTED',
    ADD COLUMN `connection_id` VARCHAR(36) NULL,
    ADD COLUMN `challenge_expires_at` DATETIME(3) NULL,
    ADD UNIQUE INDEX `zalo_personal_connections_connection_id_key` (`connection_id`),
    ADD UNIQUE INDEX `zalo_personal_connections_external_user_id_key` (`external_user_id`);
