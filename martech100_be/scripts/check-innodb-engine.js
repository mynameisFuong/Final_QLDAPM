#!/usr/bin/env node
// Read-only guard for `scripts/deploy.sh`, run right before `prisma migrate
// deploy`. `npm run prisma:migrate` (local dev) already auto-patches every
// new migration with ENGINE=InnoDB via ensure-innodb-engine.js — this host's
// MySQL/MariaDB default-storage-engine is MyISAM and cannot be changed
// (shared hosting, no SUPER privilege), so a CREATE TABLE without it
// silently creates a MyISAM table there. This only catches a migration that
// bypassed that workflow (hand-written, or authored elsewhere) before it
// reaches production — it does not modify anything itself.
const fs = require('fs');
const path = require('path');

// Pre-existing migrations (authored before this check existed) that are
// already applied on production — confirmed on 2026-10-23 that every table
// they create is actually InnoDB there despite the missing ENGINE clause in
// their SQL, and `prisma migrate deploy` would refuse to re-apply an already
// applied migration whose file was edited afterwards (checksum mismatch), so
// these cannot be retroactively fixed. Grandfathered in; never add to this
// list going forward — `npm run prisma:migrate` already prevents new offenders.
const IGNORED_MIGRATIONS = new Set([
  '20260930082810_init',
  '20260930141823_oauth_and_token_encryption',
  '20261001000000_settings_and_fb_avatar',
  '20261001120000_page_insights',
  '20261001151008_move_page_token_to_facebook_page_tokens',
  '20261002180000_inbox_persistence',
  '20261002210000_customer_tags_and_pinned_threads',
  '20261005100000_tiktok_persistence',
  '20261005160000_activity_log_and_notifications',
  '20261005160000_youtube_foundation',
  '20261005170000_youtube_oauth_state',
  '20261005170000_zalo_tags',
  '20261006040000_tiktok_comments',
  '20261006050000_tiktok_business_comment_sync',
  '20261006060000_tiktok_video_publish',
  '20261007100000_youtube_analytics_daily',
  '20261010010000_zalo_c1_state',
  '20261012090000_unified_crm',
  '20261013143000_add_tiktok_manual_crawler_token',
  '20261015023000_add_tiktok_video_metric_snapshots',
  '20261019120000_add_webhook_apps',
  '20261021120000_youtube_webhook_comment_observation',
]);

const migrationsDir = path.join(__dirname, '..', 'prisma', 'migrations');

const dirs = fs
  .readdirSync(migrationsDir)
  .filter((name) => fs.statSync(path.join(migrationsDir, name)).isDirectory())
  .sort();

const offenders = [];

for (const dir of dirs) {
  if (IGNORED_MIGRATIONS.has(dir)) continue;

  const sqlPath = path.join(migrationsDir, dir, 'migration.sql');
  if (!fs.existsSync(sqlPath)) continue;

  const sql = fs.readFileSync(sqlPath, 'utf8');
  const statements = sql.match(
    /CREATE TABLE\s+(?:IF NOT EXISTS\s+)?`[^`]+`[\s\S]*?;/g,
  );
  if (!statements) continue;

  for (const statement of statements) {
    if (!/ENGINE\s*=/i.test(statement)) {
      const tableName = statement.match(/`([^`]+)`/)[1];
      offenders.push(`${dir}/migration.sql: \`${tableName}\``);
    }
  }
}

if (offenders.length > 0) {
  console.error(
    '[check-innodb-engine] CREATE TABLE missing ENGINE=InnoDB — on this ' +
      "host's MyISAM default this would silently create a MyISAM table:",
  );
  for (const offender of offenders) {
    console.error(`  - ${offender}`);
  }
  console.error(
    '\nFix: edit the migration.sql to add ENGINE=InnoDB (or regenerate it ' +
      'via `npm run prisma:migrate`, which does this automatically), then redeploy.',
  );
  process.exit(1);
}

console.log('[check-innodb-engine] All CREATE TABLE statements specify ENGINE=InnoDB.');
