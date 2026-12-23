-- Existing accounts remain personal until explicitly linked to an organization.
ALTER TABLE `tiktok_accounts` ADD COLUMN `org_id` VARCHAR(36) NULL,
    ADD INDEX `tiktok_accounts_org_id_connected_by_id_idx` (`org_id`, `connected_by_id`);
ALTER TABLE `tiktok_oauth_states` ADD COLUMN `org_id` VARCHAR(36) NULL;
