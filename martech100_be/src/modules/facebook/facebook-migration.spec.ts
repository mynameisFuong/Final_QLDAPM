import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Facebook permissions MariaDB migration', () => {
  const sql = readFileSync(
    resolve(
      __dirname,
      '../../../prisma/migrations/20261001090000_facebook_page_permissions_mysql/migration.sql',
    ),
    'utf8',
  );

  it('does not create foreign keys to any legacy MyISAM table', () => {
    const legacyTables = [
      'users',
      'facebook_pages',
      'facebook_tokens',
      'facebook_oauth_states',
      'user_settings',
      'conversations',
      'customers',
      'customer_notes',
      '_prisma_migrations',
    ];

    for (const table of legacyTables) {
      expect(sql).not.toContain(`REFERENCES \`${table}\``);
    }
  });

  it('keeps only the four foreign keys between new InnoDB tables', () => {
    const foreignKeys =
      sql.match(/ADD CONSTRAINT\s+`[^`]+`\s+FOREIGN KEY/gi) ?? [];

    expect(foreignKeys).toHaveLength(4);
    expect(sql).toContain('REFERENCES `facebook_page_resources`(`id`)');
    expect(sql).toContain('REFERENCES `facebook_connections`(`id`)');
  });

  it('creates every new table as utf8mb4 InnoDB', () => {
    const createTables = sql.match(/CREATE TABLE\s+`[^`]+`/gi) ?? [];
    const innodbTables =
      sql.match(
        /\) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;/gi,
      ) ?? [];

    expect(createTables).toHaveLength(5);
    expect(innodbTables).toHaveLength(createTables.length);
  });
});
