-- Read-only postflight after both approved repair phases.
-- This script does not print token values.

SELECT
    `column_name`,
    `column_type`,
    `is_nullable`,
    `column_default`
FROM `information_schema`.`columns`
WHERE `table_schema` = DATABASE()
  AND `table_name` = 'facebook_pages'
  AND `column_name` IN (
      'user_id',
      'page_access_token',
      'link_status',
      'initial_synced_at'
  )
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
    ) AS `token_non_empty`,
    SUM(`link_status` = 'LINKED') AS `linked_pages`,
    SUM(`link_status` = 'NOT_LINKED') AS `not_linked_pages`
FROM `facebook_pages`;

-- Must return zero rows.
SELECT
    `page_id`,
    COUNT(*) AS `duplicate_count`
FROM `facebook_pages`
GROUP BY `page_id`
HAVING COUNT(*) > 1;

SELECT
    COUNT(*) AS `user_link_rows`,
    COUNT(DISTINCT `page_id`, `user_id`) AS `distinct_user_links`
FROM `facebook_page_user_links`;

-- All three values must be zero.
SELECT
    SUM(fp.`id` IS NULL) AS `links_without_page`,
    SUM(u.`id` IS NULL) AS `links_without_user`,
    COUNT(*) - COUNT(DISTINCT links.`page_id`, links.`user_id`)
        AS `duplicate_links`
FROM `facebook_page_user_links` AS links
LEFT JOIN `facebook_pages` AS fp
    ON fp.`id` = links.`page_id`
LEFT JOIN `users` AS u
    ON u.`id` = links.`user_id`;

-- Must return mismatch_count = 0. Normalized state wins whenever present;
-- the legacy token is a fallback only when there is no normalized relation.
SELECT COUNT(*) AS `link_status_mismatch_count`
FROM (
    SELECT
        fp.`id`,
        fp.`link_status`,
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
        END AS `expected_link_status`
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
) AS checked
WHERE `link_status` <> `expected_link_status`;

SELECT
    (SELECT COUNT(*) FROM `facebook_connections`)
        AS `facebook_connections`,
    (SELECT COUNT(*) FROM `facebook_page_resources`)
        AS `facebook_page_resources`,
    (SELECT COUNT(*) FROM `facebook_page_connections`)
        AS `facebook_page_connections`,
    (SELECT COUNT(*) FROM `facebook_pages`)
        AS `facebook_pages`,
    (SELECT COUNT(*) FROM `facebook_tokens`)
        AS `facebook_tokens`,
    (SELECT COUNT(*) FROM `page_access_requests`)
        AS `page_access_requests`,
    (SELECT COUNT(*) FROM `user_page_permissions`)
        AS `user_page_permissions`;
