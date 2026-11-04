-- The previous migration created these two tables without an explicit
-- charset, so MySQL defaulted them to latin1 instead of this database's
-- utf8mb4_unicode_ci — corrupting Vietnamese text (e.g. "mới" -> "m?i").
-- No real data exists yet in either table, so a straight conversion is safe.
ALTER TABLE `activity_logs` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `notifications` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
