-- Zalo tags move from being scoped per nick (`account_id`) to being scoped
-- per user: a user who has connected several Zalo nicks should see and
-- reuse the same tag catalogue across all of them, instead of each nick
-- keeping its own disconnected set.

-- 1. Add the new column and backfill it from the owning nick.
ALTER TABLE `zalo_tags` ADD COLUMN `user_id` VARCHAR(36) NULL AFTER `account_id`;

UPDATE `zalo_tags` t
  JOIN `zalo_personal_connections` a ON a.id = t.account_id
  SET t.user_id = a.user_id;

-- 2. Two nicks of the same user may already have a same-named tag (it was
-- only unique per account_id before) — merge those into one row so the new
-- (user_id, name) unique index doesn't choke on them. The lowest id per
-- (user_id, name) survives; every FK pointing at a loser is repointed to
-- the survivor first (dropping the link outright if the survivor is
-- already linked to the same row, to avoid a duplicate-key PK clash).
DELETE ct FROM `zalo_conversation_tags` ct
  JOIN `zalo_tags` t ON t.id = ct.tag_id
  JOIN (
    SELECT user_id, name, MIN(id) AS keep_id FROM `zalo_tags` GROUP BY user_id, name
  ) survivor ON survivor.user_id = t.user_id AND survivor.name = t.name
  JOIN `zalo_conversation_tags` existing
    ON existing.conversation_id = ct.conversation_id AND existing.tag_id = survivor.keep_id
  WHERE t.id <> survivor.keep_id;

UPDATE `zalo_conversation_tags` ct
  JOIN `zalo_tags` t ON t.id = ct.tag_id
  JOIN (
    SELECT user_id, name, MIN(id) AS keep_id FROM `zalo_tags` GROUP BY user_id, name
  ) survivor ON survivor.user_id = t.user_id AND survivor.name = t.name
  SET ct.tag_id = survivor.keep_id
  WHERE t.id <> survivor.keep_id;

DELETE ft FROM `zalo_friend_tags` ft
  JOIN `zalo_tags` t ON t.id = ft.tag_id
  JOIN (
    SELECT user_id, name, MIN(id) AS keep_id FROM `zalo_tags` GROUP BY user_id, name
  ) survivor ON survivor.user_id = t.user_id AND survivor.name = t.name
  JOIN `zalo_friend_tags` existing
    ON existing.friend_id = ft.friend_id AND existing.tag_id = survivor.keep_id
  WHERE t.id <> survivor.keep_id;

UPDATE `zalo_friend_tags` ft
  JOIN `zalo_tags` t ON t.id = ft.tag_id
  JOIN (
    SELECT user_id, name, MIN(id) AS keep_id FROM `zalo_tags` GROUP BY user_id, name
  ) survivor ON survivor.user_id = t.user_id AND survivor.name = t.name
  SET ft.tag_id = survivor.keep_id
  WHERE t.id <> survivor.keep_id;

DELETE t FROM `zalo_tags` t
  JOIN (
    SELECT user_id, name, MIN(id) AS keep_id FROM `zalo_tags` GROUP BY user_id, name
  ) survivor ON survivor.user_id = t.user_id AND survivor.name = t.name
  WHERE t.id <> survivor.keep_id;

-- 3. Drop the per-nick FK/column/index, lock down the new column and
-- replace the unique index with the per-user one. `user_id` has no DB-level
-- FK to `users`, matching every other app-enforced reference to it (users
-- is legacy MyISAM, which cannot carry InnoDB foreign keys).
ALTER TABLE `zalo_tags` DROP FOREIGN KEY `zalo_tags_account_id_fkey`;
ALTER TABLE `zalo_tags` DROP INDEX `zalo_tags_account_id_name_key`;
ALTER TABLE `zalo_tags` DROP COLUMN `account_id`;
ALTER TABLE `zalo_tags` MODIFY COLUMN `user_id` VARCHAR(36) NOT NULL;
ALTER TABLE `zalo_tags` ADD UNIQUE INDEX `zalo_tags_user_id_name_key`(`user_id`, `name`);
