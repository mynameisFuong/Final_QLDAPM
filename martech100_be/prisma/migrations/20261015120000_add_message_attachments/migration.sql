-- Non-text payloads (image, video, file, sticker, audio) on a message,
-- normalized by mapFacebookAttachments into a JSON array of
-- MessageAttachmentRecord. NULL for a plain text message. Backfill is not
-- possible: Facebook's attachment payload was never read or stored before
-- this column existed, so historical attachment-only messages stay body
-- NULL / attachments NULL (already the status quo today).
ALTER TABLE `messages` ADD COLUMN `attachments` JSON NULL;
