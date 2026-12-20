'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  normalizeAppUrl,
  extractUnreadBadge,
  isSameOriginBlobUrl,
  isRetryableServerStatus,
  isServerAddressError,
  classifyNavigation,
} = require('./url-policy.cjs');
const {
  DEFAULT_SETTINGS,
  readSettings,
  writeSettings,
} = require('./settings-store.cjs');
const { writeDesktopBuildConfig } = require('./desktop-config.cjs');

test('normalizeAppUrl accepts https, localhost/IP http, and trims trailing slashes', () => {
  assert.equal(normalizeAppUrl('https://martech.vn/'), 'https://martech.vn');
  assert.equal(normalizeAppUrl('http://localhost:3030/'), 'http://localhost:3030');
  assert.equal(normalizeAppUrl('103.56.160.35:3030'), 'http://103.56.160.35:3030');
  assert.equal(normalizeAppUrl('martech.company.vn'), 'https://martech.company.vn');

  assert.throws(() => normalizeAppUrl(''), /Vui lòng nhập/);
  assert.throws(() => normalizeAppUrl('file:///etc/passwd'), /Chỉ hỗ trợ/);
  assert.throws(() => normalizeAppUrl('javascript:alert(1)'), /Chỉ hỗ trợ/);
  assert.throws(() => normalizeAppUrl('https://user:pass@martech.vn'), /tài khoản/);
  assert.throws(() => normalizeAppUrl('https://martech.vn/?foo=1'), /query/);
});

test('extractUnreadBadge extracts 1..5+ prefixes from web tab titles', () => {
  assert.equal(extractUnreadBadge('(1) Martech100 Social Hub'), '1');
  assert.equal(extractUnreadBadge('(5+) Hộp thư đa kênh · Martech100'), '5+');
  assert.equal(extractUnreadBadge('Martech100 Social Hub'), '');
  assert.equal(extractUnreadBadge(null), '');
});

test('classifyNavigation separates same-origin, OAuth popups, external links, and unsafe URLs', () => {
  const appUrl = 'https://martech.company.vn';
  assert.equal(classifyNavigation('https://martech.company.vn/workspace/zalo', appUrl), 'same-origin');

  // Real OAuth entry points & login steps -> oauth-popup
  assert.equal(classifyNavigation('https://www.facebook.com/v26.0/dialog/oauth?client_id=1', appUrl), 'oauth-popup');
  assert.equal(classifyNavigation('https://www.facebook.com/login.php?next=foo', appUrl), 'oauth-popup');
  assert.equal(classifyNavigation('https://m.facebook.com/two_step_verification/two_factor/', appUrl), 'oauth-popup');
  assert.equal(classifyNavigation('https://accounts.google.com/o/oauth2/v2/auth', appUrl), 'oauth-popup');
  assert.equal(classifyNavigation('https://www.tiktok.com/v2/auth/authorize/', appUrl), 'oauth-popup');
  assert.equal(classifyNavigation('https://business-api.tiktok.com/portal/auth?app_id=1', appUrl), 'oauth-popup');
  assert.equal(classifyNavigation('https://oauth.zaloapp.com/v4/permission', appUrl), 'oauth-popup');
  assert.equal(classifyNavigation('https://id.zalo.me/account?continue=abc', appUrl), 'oauth-popup');

  // Normal social links -> external (default browser)
  assert.equal(classifyNavigation('https://www.facebook.com/myfanpage/posts/12345', appUrl), 'external');
  assert.equal(classifyNavigation('https://www.facebook.com/watch/?v=999', appUrl), 'external');
  assert.equal(classifyNavigation('https://scontent.fbcdn.net/v/t39.30808-6/photo.jpg', appUrl), 'external');
  assert.equal(classifyNavigation('https://www.tiktok.com/@martech/video/7123456789', appUrl), 'external');
  assert.equal(classifyNavigation('https://zalo.me/0912345678', appUrl), 'external');
  assert.equal(classifyNavigation('https://developers.zalo.me/docs/social-api', appUrl), 'external');
  assert.equal(classifyNavigation('https://www.youtube.com/watch?v=dQw4w9WgXcQ', appUrl), 'external');
  assert.equal(classifyNavigation('https://docs.example.com/guide', appUrl), 'external');

  assert.equal(classifyNavigation('file:///tmp/secret', appUrl), 'deny');
  assert.equal(classifyNavigation('javascript:alert(1)', appUrl), 'deny');

  assert.equal(classifyNavigation('about:blank', appUrl), 'deny');
  assert.equal(
    classifyNavigation('about:blank', appUrl, { allowBlankForAppOrigin: true }),
    'preview-popup',
  );
  assert.equal(
    classifyNavigation('blob:https://martech.company.vn/1234-5678', appUrl),
    'preview-popup',
  );
  assert.equal(
    classifyNavigation('blob:https://evil.example.com/1234-5678', appUrl),
    'deny',
  );
  assert.equal(isSameOriginBlobUrl('blob:https://martech.company.vn/abc', appUrl), true);
  assert.equal(isSameOriginBlobUrl('blob:null/abc', appUrl), false);
});

test('reject missing entry points and server errors only when choosing a server', () => {
  for (const code of [404, 500, 502, 503, 504, 507]) {
    assert.equal(isServerAddressError(code), true);
  }
  assert.equal(isServerAddressError(200), false);
  assert.equal(isRetryableServerStatus(404), false);
});

test('isRetryableServerStatus flags 500/502/503/504 server and gateway error responses', () => {
  assert.equal(isRetryableServerStatus(500), true);
  assert.equal(isRetryableServerStatus(502), true);
  assert.equal(isRetryableServerStatus(503), true);
  assert.equal(isRetryableServerStatus(504), true);
  assert.equal(isRetryableServerStatus(200), false);
  assert.equal(isRetryableServerStatus(400), false);
  assert.equal(isRetryableServerStatus(401), false);
  assert.equal(isRetryableServerStatus(404), false);
});

test('settings-store persists appUrl, minimizeToTray, and windowBounds safely', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'martech-desktop-settings-'));
  try {
    const file = path.join(dir, 'desktop-settings.json');
    assert.deepEqual(readSettings(file), DEFAULT_SETTINGS);

    writeSettings(file, {
      appUrl: 'https://martech.company.vn',
      minimizeToTray: false,
      windowBounds: { x: 10, y: 20, width: 1280, height: 800, isMaximized: false },
    });

    assert.deepEqual(readSettings(file), {
      appUrl: 'https://martech.company.vn',
      minimizeToTray: false,
      windowBounds: { x: 10, y: 20, width: 1280, height: 800, isMaximized: false },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('desktop-config writes build-config/desktop-config.json with validated appUrl', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'martech-desktop-config-'));
  try {
    const res = writeDesktopBuildConfig(dir, 'https://martech.company.vn/');
    assert.equal(res.appUrl, 'https://martech.company.vn');
    assert.deepEqual(JSON.parse(fs.readFileSync(res.target, 'utf8')), {
      appUrl: 'https://martech.company.vn',
    });

    const emptyRes = writeDesktopBuildConfig(dir, '');
    assert.equal(emptyRes.appUrl, null);
    assert.deepEqual(JSON.parse(fs.readFileSync(emptyRes.target, 'utf8')), {
      appUrl: null,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
