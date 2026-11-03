-- Phase 2: make the legacy facebook_pages table write-compatible with the
-- current Prisma model without removing either legacy column.
--
-- MariaDB 10.5 performs implicit commits around ALTER TABLE. This migration
-- must therefore be run only through the controlled backup/preflight/
-- repair/postflight procedure documented with the repair plan; it does not
-- rely on a surrounding transaction for rollback.

-- The current Prisma model no longer supplies user_id and permits a Page to
-- exist without a legacy token. MODIFY ... NULL only relaxes constraints; it
-- does not rewrite non-null values to NULL.
-- `IF EXISTS` because a database that never carried the legacy per-user
-- ownership column has nothing to relax here.
ALTER TABLE `facebook_pages`
    MODIFY COLUMN IF EXISTS `user_id` VARCHAR(36) NULL,
    MODIFY COLUMN IF EXISTS `page_access_token` TEXT NULL;

-- Reconcile link_status from the normalized OAuth credential whenever a
-- normalized Page connection exists. A legacy token is considered only for
-- Pages that have no normalized Page connection at all.
--
-- This mirrors the publish credential rules: both the Page connection and
-- its parent Facebook connection must be ACTIVE, carry a non-empty encrypted
-- Page token, and not be expired.
UPDATE `facebook_pages` AS fp
LEFT JOIN (
    SELECT
        fpr.`facebook_page_id`,
        MAX(
            CASE
                WHEN fpc.`status` = 'ACTIVE'
                 AND fpc.`page_token_encrypted` IS NOT NULL
                 AND CHAR_LENGTH(fpc.`page_token_encrypted`) > 0
                 AND fc.`status` = 'ACTIVE'
                 AND (
                     fpc.`token_expires_at` IS NULL
                     OR fpc.`token_expires_at` > CURRENT_TIMESTAMP(3)
                 )
                 AND (
                     fc.`expires_at` IS NULL
                     OR fc.`expires_at` > CURRENT_TIMESTAMP(3)
                 )
                THEN 1
                ELSE 0
            END
        ) AS `has_usable_token`
    FROM `facebook_page_resources` AS fpr
    INNER JOIN `facebook_page_access_connections` AS fpc
        ON fpc.`page_id` = fpr.`id`
    INNER JOIN `facebook_connections` AS fc
        ON fc.`id` = fpc.`connection_id`
    GROUP BY fpr.`facebook_page_id`
) AS normalized
    ON normalized.`facebook_page_id` = fp.`page_id`
SET fp.`link_status` =
    CASE
        WHEN normalized.`facebook_page_id` IS NOT NULL THEN
            CASE
                WHEN normalized.`has_usable_token` = 1 THEN 'LINKED'
                ELSE 'NOT_LINKED'
            END
        WHEN fp.`page_access_token` IS NOT NULL
         AND CHAR_LENGTH(fp.`page_access_token`) > 0 THEN 'LINKED'
        ELSE 'NOT_LINKED'
    END
WHERE fp.`link_status` <>
    CASE
        WHEN normalized.`facebook_page_id` IS NOT NULL THEN
            CASE
                WHEN normalized.`has_usable_token` = 1 THEN 'LINKED'
                ELSE 'NOT_LINKED'
            END
        WHEN fp.`page_access_token` IS NOT NULL
         AND CHAR_LENGTH(fp.`page_access_token`) > 0 THEN 'LINKED'
        ELSE 'NOT_LINKED'
    END;
