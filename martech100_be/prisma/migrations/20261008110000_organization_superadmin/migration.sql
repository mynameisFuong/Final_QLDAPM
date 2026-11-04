ALTER TABLE `organizations`
  ADD COLUMN `superadmin_id` VARCHAR(36) NULL AFTER `created_by`;

-- Existing organization creators become their organization's sole Superadmin;
-- existing members become tenant-scoped Admin accounts.
UPDATE `organizations`
SET `superadmin_id` = `created_by`
WHERE `superadmin_id` IS NULL;

UPDATE `users` u
INNER JOIN `organization_members` om ON om.`user_id` = u.`id`
INNER JOIN `organizations` o ON o.`id` = om.`org_id`
SET u.`role` = CASE
  WHEN u.`id` = o.`superadmin_id` THEN 'superadmin'
  ELSE 'admin'
END;

ALTER TABLE `organizations`
  MODIFY `superadmin_id` VARCHAR(36) NOT NULL,
  ADD UNIQUE INDEX `organizations_superadmin_id_key`(`superadmin_id`);
