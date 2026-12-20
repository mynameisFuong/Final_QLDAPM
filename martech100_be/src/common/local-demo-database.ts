import { NotFoundException } from '@nestjs/common';

type LocalDemoFlag =
  | 'FB_INBOX_LOCAL_DEMO_REPLIES'
  | 'MCP_LOCAL_DEMO_EXCHANGE'
  | 'ZALO_INBOX_LOCAL_DEMO_REPLIES'
  | 'ZALO_BULK_LOCAL_DEMO';

export function localDemoDatabaseEnabled(flag: LocalDemoFlag) {
  if (process.env.NODE_ENV !== 'development' || process.env[flag] !== 'true')
    return false;
  const database = URL.parse(process.env.DATABASE_URL ?? '');
  return (
    database?.protocol === 'mysql:' &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(database.hostname) &&
    /^\/martech100_compare_\d+$/.test(database.pathname)
  );
}

export function assertLocalDemoDatabase(flag: LocalDemoFlag) {
  if (!localDemoDatabaseEnabled(flag)) throw new NotFoundException();
}
