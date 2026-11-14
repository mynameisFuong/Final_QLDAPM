/**
 * The Zalo upload ceiling is 1 GB in production. Allocating a buffer that
 * size to prove the guard works would make the suite slow and memory-hungry,
 * so the specs run against a 16 MB ceiling instead (above the largest fixture) — the limit itself is read
 * from this variable at import time (`ZALO_FILE_BYTES`), so the guards under
 * test are exactly the production ones, only smaller.
 */
process.env.ZALO_UPLOAD_MAX_FILE_BYTES ??= String(16 * 1024 * 1024);

import * as fs from 'fs';
import * as path from 'path';

/**
 * Unit tests run services outside a Nest request, where `I18nContext.current()`
 * is undefined. This stands in for it with the real `en` catalogue (the
 * app's fallback language), so messages and `{arg}` interpolation behave as
 * they do in production. A spec that needs something else can still
 * `jest.mock('nestjs-i18n', ...)` itself.
 */
const dir = path.join(__dirname, '..', 'i18n', 'en');
const catalogue = new Map<string, Record<string, unknown>>();

function lookup(key: string): string {
  const [namespace, ...rest] = key.split('.');
  if (!catalogue.has(namespace)) {
    const file = path.join(dir, `${namespace}.json`);
    catalogue.set(
      namespace,
      fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {},
    );
  }
  const value = rest.reduce<unknown>(
    (node, part) =>
      node && typeof node === 'object'
        ? (node as Record<string, unknown>)[part]
        : undefined,
    catalogue.get(namespace),
  );
  return typeof value === 'string' ? value : key;
}

jest.mock('nestjs-i18n', () => {
  const actual = jest.requireActual('nestjs-i18n');
  const t = (key: string, options?: { args?: Record<string, unknown> }) =>
    lookup(key).replace(/\{(\w+)\}/g, (match, name: string) =>
      options?.args && name in options.args
        ? String(options.args[name])
        : match,
    );
  return { ...actual, I18nContext: { current: () => ({ t, lang: 'en' }) } };
});
