// Prisma 5. Keep applied MariaDB migrations immutable. Build the MySQL 8
// deployment tree in a private temp directory, including the unchanged history.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const expected = {
  '20261002150000_facebook_pages_shared_by_page_id': 2,
  '20261005120000_repair_facebook_schema_drift': 5,
  '20261005121000_repair_facebook_page_compatibility': 2,
  '20261005122000_cleanup_legacy_facebook_page_ownership': 2,
};
function convert(name, sql) {
  let count = 0;
  function guard(table, kind, field, statement, create) {
    count++;
    const view = kind === 'INDEX' ? 'STATISTICS' : 'COLUMNS';
    const predicate = "TABLE_SCHEMA=DATABASE() AND TABLE_NAME='" + table +
      "' AND " + kind + "_NAME='" + field + "'";
    const ddl = "'" + statement.replaceAll("'", "''") + "'";
    return [
      'SET @compat_sql = IF(EXISTS(SELECT 1 FROM information_schema.' + view +
        ' WHERE ' + predicate + '), ' + (create ? "'SELECT 1', " + ddl : ddl + ", 'SELECT 1'") + ');',
      'PREPARE compat_stmt FROM @compat_sql;',
      'EXECUTE compat_stmt;',
      'DEALLOCATE PREPARE compat_stmt;',
    ].join('\n');
  }
  // Only the legacy Facebook files below use MariaDB conditional DDL.
  // Keep ENUM commas and quoted literals intact when splitting ALTER clauses.
  const result = sql
    .replace(/^(CREATE (?:UNIQUE )?INDEX|DROP INDEX) IF (?:NOT )?EXISTS (`(\w+)`\s+ON `(\w+)`[^;]*);/gm,
      (_, op, rest, field, table) => guard(table, 'INDEX', field, op + ' ' + rest, op.startsWith('CREATE')))
    .replace(/^ALTER TABLE `facebook_pages`\s+((?:ADD|MODIFY|DROP) (?:COLUMN|INDEX) IF [^;]+);/gm,
      (_, clauses) => clauses.split(/,\s*(?=(?:ADD|MODIFY|DROP) COLUMN )/).map(clause => {
        const [, op, kind, field] = /^(ADD|MODIFY|DROP) (COLUMN|INDEX) IF (?:NOT )?EXISTS `(\w+)`/.exec(clause);
        const ddl = 'ALTER TABLE `facebook_pages` ' + clause.replace(/ IF (?:NOT )?EXISTS /, ' ');
        return guard('facebook_pages', kind, field, ddl, op === 'ADD');
      }).join('\n'));
  if (count !== expected[name]) throw Error('Unexpected legacy DDL in ' + name);
  return result;
}

function deploy() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'martech-mysql8-'));
  try {
    fs.cpSync(path.join(__dirname, '../prisma'), tmp, { recursive: true });
    for (const name of Object.keys(expected)) {
      const file = path.join(tmp, 'migrations', name, 'migration.sql');
      fs.writeFileSync(file, convert(name, fs.readFileSync(file, 'utf8')));
    }
    const result = spawnSync(process.execPath,
      [require.resolve('prisma'), 'migrate', 'deploy', '--schema', path.join(tmp, 'schema.prisma')],
      { stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
if (require.main === module) deploy();
module.exports = { convert, expected };
