-- A user may now belong to several organizations at once, instead of at
-- most one. `organization_members_user_id_key` enforced the old limit;
-- replace it with a composite unique on (org_id, user_id) — a user still
-- can't appear twice in the *same* org, but can appear in several.
ALTER TABLE `organization_members`
  DROP INDEX `organization_members_user_id_key`,
  ADD INDEX `organization_members_user_id_idx`(`user_id`),
  ADD UNIQUE INDEX `organization_members_org_id_user_id_key`(`org_id`, `user_id`);
