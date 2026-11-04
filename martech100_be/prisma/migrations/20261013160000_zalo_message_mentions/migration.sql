-- @mentions inside a message's body — [{pos, uid, len}], group threads only.
ALTER TABLE `zalo_messages`
  ADD COLUMN `mentions` JSON NULL;
