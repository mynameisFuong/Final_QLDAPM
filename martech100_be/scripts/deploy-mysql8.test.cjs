'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { convert, expected } = require('./deploy-mysql8.cjs');

for (const [name, count] of Object.entries(expected)) {
  test('MySQL 8 compatible conditional DDL for ' + name, () => {
    const source = fs.readFileSync(path.join(__dirname, '../prisma/migrations', name, 'migration.sql'), 'utf8');
    const sql = convert(name, source);
    assert.equal(sql.match(/^EXECUTE compat_stmt;/gm)?.length, count);
    assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /(INDEX|COLUMN) IF (NOT )?EXISTS/i);
    assert.throws(() => convert(name, ''), /Unexpected legacy DDL/);
    if (name.includes('schema_drift')) {
      assert.match(sql, /ENUM\(''LINKED'', ''NOT_LINKED''\)/);
      assert.match(sql, /'SELECT 1', 'ALTER TABLE `facebook_pages` ADD COLUMN/);
    }
    if (name.includes('cleanup')) {
      assert.match(sql, /'ALTER TABLE `facebook_pages` DROP COLUMN `user_id`', 'SELECT 1'/);
    }
  });
}
