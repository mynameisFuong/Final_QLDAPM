-- Read-only preflight for the controlled Facebook Phase 1 + Phase 2 repair.
-- This script does not print token values.

SELECT
    VERSION() AS `server_version`,
    DATABASE() AS `database_name`,
    @@default_storage_engine AS `default_storage_engine`;

SELECT
    `table_name`,
    `engine`,
    `table_collation`
FROM `information_schema`.`tables`
WHERE `table_schema` = DATABASE()
  AND `table_name` IN (
      'users',
      'facebook_pages',
      'facebook_tokens',
      'facebook_connections',
      'facebook_page_resources',
      'facebook_page_connections',
      'facebook_page_user_links',
      'facebook_page_tokens'
  )
ORDER BY `table_name`;

SELECT
    `column_name`,
    `column_type`,
    `is_nullable`,
    `column_default`
FROM `information_schema`.`columns`
WHERE `table_schema` = DATABASE()
  AND `table_name` = 'facebook_pages'
ORDER BY `ordinal_position`;

SELECT
    COUNT(*) AS `total_pages`,
    SUM(`user_id` IS NULL) AS `user_id_nulls`,
    SUM(`user_id` IS NOT NULL) AS `user_id_non_nulls`,
    COUNT(DISTINCT `user_id`) AS `distinct_user_ids`,
    SUM(
        `page_access_token` IS NULL
        OR CHAR_LENGTH(`page_access_token`) = 0
    ) AS `token_null_or_empty`,
    SUM(
        `page_access_token` IS NOT NULL
        AND CHAR_LENGTH(`page_access_token`) > 0
    ) AS `token_non_empty`
FROM `facebook_pages`;

-- Must return zero rows before adding the global unique page_id index.
SELECT
    `page_id`,
    COUNT(*) AS `duplicate_count`
FROM `facebook_pages`
GROUP BY `page_id`
HAVING COUNT(*) > 1;

SELECT
    COUNT(*) AS `normalized_page_connections`,
    COUNT(DISTINCT fp.`id`) AS `matched_legacy_pages`,
    SUM(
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
    ) AS `usable_normalized_connections`,
    SUM(fp.`id` IS NULL) AS `connections_without_legacy_page`,
    SUM(u.`id` IS NULL) AS `connections_without_user`,
    SUM(fp.`id` IS NOT NULL AND fp.`user_id` = fc.`user_id`)
        AS `legacy_user_matches_connection`,
    SUM(fp.`id` IS NOT NULL AND fp.`user_id` <> fc.`user_id`)
        AS `legacy_user_mismatches_connection`
FROM `facebook_page_connections` AS fpc
INNER JOIN `facebook_page_resources` AS fpr
    ON fpr.`id` = fpc.`page_id`
INNER JOIN `facebook_connections` AS fc
    ON fc.`id` = fpc.`connection_id`
LEFT JOIN `facebook_pages` AS fp
    ON fp.`page_id` = fpr.`facebook_page_id`
LEFT JOIN `users` AS u
    ON u.`id` = fc.`user_id`;

-- Expected rows for facebook_page_user_links after Phase 1.
SELECT COUNT(*) AS `expected_user_link_rows`
FROM (
    SELECT fp.`id`, fc.`user_id`
    FROM `facebook_page_connections` AS fpc
    INNER JOIN `facebook_page_resources` AS fpr
        ON fpr.`id` = fpc.`page_id`
    INNER JOIN `facebook_connections` AS fc
        ON fc.`id` = fpc.`connection_id`
    INNER JOIN `facebook_pages` AS fp
        ON fp.`page_id` = fpr.`facebook_page_id`
    INNER JOIN `users` AS u
        ON u.`id` = fc.`user_id`
    WHERE fpc.`page_token_encrypted` IS NOT NULL
      AND CHAR_LENGTH(fpc.`page_token_encrypted`) > 0
    GROUP BY fp.`id`, fc.`user_id`
) AS candidates;

-- Expected normalized-aware link_status classification after Phase 2.
SELECT
    `derived_status`,
    COUNT(*) AS `page_count`
FROM (
    SELECT
        fp.`id`,
        CASE
            WHEN normalized.`facebook_page_id` IS NOT NULL THEN
                CASE
                    WHEN normalized.`has_usable_token` = 1
                    THEN 'LINKED'
                    ELSE 'NOT_LINKED'
                END
            WHEN fp.`page_access_token` IS NOT NULL
             AND CHAR_LENGTH(fp.`page_access_token`) > 0
            THEN 'LINKED'
            ELSE 'NOT_LINKED'
        END AS `derived_status`
    FROM `facebook_pages` AS fp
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
        INNER JOIN `facebook_page_connections` AS fpc
            ON fpc.`page_id` = fpr.`id`
        INNER JOIN `facebook_connections` AS fc
            ON fc.`id` = fpc.`connection_id`
        GROUP BY fpr.`facebook_page_id`
    ) AS normalized
        ON normalized.`facebook_page_id` = fp.`page_id`
) AS classified
GROUP BY `derived_status`
ORDER BY `derived_status`;

SELECT
    `migration_name`,
    `finished_at`,
    `rolled_back_at`,
    `applied_steps_count`
FROM `_prisma_migrations`
ORDER BY `started_at`;
