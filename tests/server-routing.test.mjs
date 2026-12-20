import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  normalizePrefix,
  parsePathname,
  isBackendPath,
} = require('../server-routing.js');

describe('server-routing', () => {
  it('normalizes api prefixes consistently', () => {
    assert.equal(normalizePrefix('api/v1'), '/api/v1');
    assert.equal(normalizePrefix('/api/v1/'), '/api/v1');
    assert.equal(normalizePrefix(''), '/api/v1');
    assert.equal(normalizePrefix(undefined), '/api/v1');
    assert.equal(normalizePrefix('/custom/v2/'), '/custom/v2');
  });

  it('parses pathname and strips query strings', () => {
    assert.equal(parsePathname('/api/v1/health?ready=1'), '/api/v1/health');
    assert.equal(parsePathname('/workspace/zalo?tab=inbox'), '/workspace/zalo');
    assert.equal(parsePathname(''), '/');
    assert.equal(parsePathname(undefined), '/');
  });

  it('routes backend API and AdminJS paths to NestJS', () => {
    assert.equal(isBackendPath('/api/v1'), true);
    assert.equal(isBackendPath('/api/v1/health'), true);
    assert.equal(isBackendPath('/api/v1/health/ready'), true);
    assert.equal(
      isBackendPath('/api/v1/integrations/zalo-personal/accounts/123'),
      true,
    );
    assert.equal(isBackendPath('/admin'), true);
    assert.equal(isBackendPath('/admin/resources/User'), true);
  });

  it('keeps Next.js pages, admin user management, static chunks, and FE API proxy routes on Next.js', () => {
    assert.equal(isBackendPath('/'), false);
    assert.equal(isBackendPath('/admin/users'), false);
    assert.equal(isBackendPath('/admin/users/bulk'), false);
    assert.equal(isBackendPath('/workspace/zalo/bulk-messaging'), false);
    assert.equal(isBackendPath('/_next/static/chunk.js'), false);
    assert.equal(isBackendPath('/api/facebook/pages'), false);
    assert.equal(isBackendPath('/api/zalo/bulk-campaigns'), false);
    assert.equal(isBackendPath('/api/tiktok/oauth/start'), false);
    assert.equal(isBackendPath('/api/youtube/channels/1/upload'), false);
    assert.equal(isBackendPath('/api/insights/posts'), false);
    assert.equal(isBackendPath('/administrator'), false);
    assert.equal(isBackendPath('/api/v10/other'), false);
  });

  it('respects a custom apiPrefix', () => {
    assert.equal(isBackendPath('/internal/api/health', 'internal/api'), true);
    assert.equal(isBackendPath('/api/v1/health', 'internal/api'), false);
  });
});
