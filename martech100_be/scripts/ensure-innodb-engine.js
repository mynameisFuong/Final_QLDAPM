#!/usr/bin/env node
// Prisma's MySQL migration SQL never specifies ENGINE on CREATE TABLE —
// it relies on the server's default-storage-engine. On this project's
// production MySQL/MariaDB host that default is MyISAM (shared hosting,
// no SUPER privilege to change it), so every migration created without an
// explicit ENGINE silently creates a MyISAM table there — no transactions,
// and any foreign key referencing it is dropped without error. This has
// already required multiple repair migrations (see
// prisma/migrations/20261006120000_repair_zalo_tags_engine and friends).
//
// Run right after `prisma migrate dev --create-only` (see the
// `prisma:migrate` npm script) to patch the newly generated migration.sql
// before it gets applied, so every future CREATE TABLE gets ENGINE=InnoDB
// without relying on anyone remembering to add it by hand.
const fs = require('fs');
const path = require('path');

const migrationsDir = path.join(__dirname, '..', 'prisma', 'migrations');

const dirs = fs
  .readdirSync(migrationsDir)
  .filter((name) => fs.statSync(path.join(migrationsDir, name)).isDirectory())
  .sort();

const latest = dirs[dirs.length - 1];
if (!latest) {
  process.exit(0);
}

const sqlPath = path.join(migrationsDir, latest, 'migration.sql');
if (!fs.existsSync(sqlPath)) {
  process.exit(0);
}

const original = fs.readFileSync(sqlPath, 'utf8');
let changed = 0;

const patched = original.replace(
  /CREATE TABLE\s+(?:IF NOT EXISTS\s+)?`[^`]+`[\s\S]*?;/g,
  (statement) => {
    if (/ENGINE\s*=/i.test(statement)) {
      return statement;
    }
    const closingParen = statement.lastIndexOf(')');
    if (closingParen === -1) {
      return statement;
    }
    changed += 1;
    return (
      statement.slice(0, closingParen + 1) +
      ' ENGINE=InnoDB' +
      statement.slice(closingParen + 1)
    );
  },
);

if (changed > 0) {
  fs.writeFileSync(sqlPath, patched);
  console.log(
    `[ensure-innodb-engine] Added ENGINE=InnoDB to ${changed} CREATE TABLE statement(s) in ${latest}/migration.sql`,
  );
} else {
  console.log(
    `[ensure-innodb-engine] ${latest}/migration.sql already has ENGINE=InnoDB everywhere, nothing to do.`,
  );
}
