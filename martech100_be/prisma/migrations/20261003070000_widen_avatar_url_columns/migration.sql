-- Facebook CDN avatar URLs routinely exceed VARCHAR(191) once signed query
-- params are included, which made saving one throw "Data too long for
-- column" (surfaced to callers as a 500). Widen both avatar URL columns to
-- TEXT; existing rows are unaffected (MySQL ALTER COLUMN TEXT is lossless
-- for VARCHAR data).
ALTER TABLE `facebook_tokens` MODIFY `fb_avatar_url` TEXT NULL;
ALTER TABLE `facebook_pages` MODIFY `avatar_url` TEXT NULL;
