-- Backfill `user_page_permissions.can_view` for users who already had
-- access to a Facebook Page before the page-permission system
-- (`user_page_permissions`) existed.
--
-- That table was introduced empty by
-- 20261001090000_facebook_page_permissions_mysql and nothing has ever
-- granted a permission row for a Page synced before then. The inbox
-- (CrmAccessService.scope()) only shows Pages with an explicit
-- `user_page_permissions.can_view = true` row, so this silently hid data
-- that is still in the database — a user's already-connected Pages and
-- conversations never disappeared, they just stopped being visible the
-- moment this gate shipped.
--
-- Source of "this user already had access": `facebook_page_connections`,
-- the user<->page link table (derived from normalized OAuth connections by
-- the 20261005120000 repair, and named `facebook_page_user_links` until
-- 20261007150000_reconcile_facebook_connection_schema renamed it to its
-- current name — by this point in history that's the only name it has).
-- This is an additive signal only; it never revokes or alters an existing
-- `user_page_permissions` row, and the NOT EXISTS guard makes it safe to
-- apply more than once.
INSERT INTO `user_page_permissions` (
    `id`, `user_id`, `page_id`, `can_view`, `can_create_post`,
    `can_reply_comment`, `can_reply_message`, `can_view_analytics`,
    `created_at`, `updated_at`
)
SELECT
    UUID(),
    legacy.`user_id`,
    fpr.`id`,
    1, 0, 0, 0, 0,
    CURRENT_TIMESTAMP(3),
    CURRENT_TIMESTAMP(3)
FROM (
    SELECT fpc.`page_id`, fpc.`user_id` FROM `facebook_page_connections` AS fpc
) AS legacy
INNER JOIN `facebook_pages` AS fp ON fp.`id` = legacy.`page_id`
INNER JOIN `facebook_page_resources` AS fpr ON fpr.`facebook_page_id` = fp.`page_id`
WHERE NOT EXISTS (
    SELECT 1 FROM `user_page_permissions` AS existing
    WHERE existing.`user_id` = legacy.`user_id`
      AND existing.`page_id` = fpr.`id`
);
