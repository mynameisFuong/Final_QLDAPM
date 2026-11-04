-- Additive only. Supports recalling a message ("thu hồi") and recording that
-- one was recalled.
--
-- client_message_id: Zalo's undo endpoint needs both the global msgId and the
-- client-side cliMsgId, so the latter has to be captured when the message is
-- first stored.
-- undone_at: the row is kept rather than deleted, so a recalled message still
-- shows in the thread as recalled instead of silently vanishing.
ALTER TABLE `zalo_messages`
  ADD COLUMN `client_message_id` VARCHAR(191) NULL,
  ADD COLUMN `undone_at` DATETIME(3) NULL;
