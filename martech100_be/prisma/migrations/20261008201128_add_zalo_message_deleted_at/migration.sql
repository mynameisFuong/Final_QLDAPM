-- A "chat.delete" ("xóa") event marks its target with this instead of
-- actually removing the row — every read query excludes it, but the data
-- itself is kept, unlike `undoneAt`'s "thu hồi" which still shows a
-- placeholder.
ALTER TABLE `zalo_messages`
  ADD COLUMN `deleted_at` DATETIME(3) NULL;
