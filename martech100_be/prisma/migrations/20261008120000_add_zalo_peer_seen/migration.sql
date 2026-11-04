-- Tracks the newest message of OURS that the peer has seen ("đã xem"),
-- reported by zca-js's `seen_messages` listener event.
ALTER TABLE `zalo_conversations`
  ADD COLUMN `peer_seen_message_id` VARCHAR(191) NULL,
  ADD COLUMN `peer_seen_at` DATETIME(3) NULL;
