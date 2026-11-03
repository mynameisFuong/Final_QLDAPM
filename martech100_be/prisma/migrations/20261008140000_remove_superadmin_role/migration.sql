-- Collapses the "superadmin" role back into "admin": every org admin now
-- sees and manages the whole organization (same as the old superadmin),
-- instead of only the one user who originally created it.
UPDATE `users` SET `role` = 'admin' WHERE `role` = 'superadmin';

ALTER TABLE `users`
  MODIFY `role` ENUM('admin', 'member') NOT NULL DEFAULT 'member';

ALTER TABLE `organizations`
  DROP INDEX `organizations_superadmin_id_key`,
  DROP COLUMN `superadmin_id`;
