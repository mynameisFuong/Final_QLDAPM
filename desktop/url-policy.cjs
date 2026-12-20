'use strict';

const FACEBOOK_AUTH_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'business.facebook.com',
]);

const FACEBOOK_AUTH_PATH_RE =
  /^\/(?:v\d+(?:\.\d+)?\/)?dialog\/(?:oauth|return)(?:\/|$)|^\/login(?:\.php|\/|$)|^\/oauth(?:\/|$)|^\/two_step_verification(?:\/|$)|^\/checkpoint(?:\/|$)|^\/(?:privacy\/)?consent(?:\/|$)|^\/r\.php$/i;

const TIKTOK_AUTH_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
]);

const TIKTOK_AUTH_PATH_RE =
  /^\/(?:v\d+\/auth\/authorize|auth\/authorize|login|passport)(?:\/|$)/i;

function isOAuthUrl(url) {
  const host = url.hostname.toLowerCase();
  const path = url.pathname || '/';

  if (
    host === 'accounts.google.com' ||
    host === 'accounts.youtube.com' ||
    (host.endsWith('.google.com') &&
      (path.startsWith('/o/oauth2') || path.startsWith('/signin')))
  ) {
    return true;
  }

  if (FACEBOOK_AUTH_HOSTS.has(host) && FACEBOOK_AUTH_PATH_RE.test(path)) {
    return true;
  }

  if (host === 'open-api.tiktok.com' || host === 'open.tiktokapis.com') {
    return true;
  }
  if (
    host === 'business-api.tiktok.com' &&
    /^\/(?:portal\/auth|open_api\/.*oauth)/i.test(path)
  ) {
    return true;
  }
  if (host === 'ads.tiktok.com' && /^\/marketing_api\/auth(?:\/|$)/i.test(path)) {
    return true;
  }
  if (TIKTOK_AUTH_HOSTS.has(host) && TIKTOK_AUTH_PATH_RE.test(path)) {
    return true;
  }

  if (host === 'oauth.zaloapp.com' || host === 'id.zalo.me') {
    return true;
  }

  return false;
}

/**
 * Normalizes a Martech Web URL entered at build-time or via setup UI.
 * Allows http/https origins (and optional base path) while rejecting unsafe schemes or credentials.
 */
function normalizeAppUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('Vui lòng nhập địa chỉ web Martech100 (ví dụ https://martech.example.com hoặc http://localhost:3030).');
  }

  let trimmed = raw.trim();
  const hasExplicitScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ||
    /^(javascript|data|vbscript|mailto|tel|file):/i.test(trimmed);
  if (!hasExplicitScheme) {
    const looksLocal = /^(localhost|127\.0\.0\.1|\[::1\]|\d{1,3}(?:\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(trimmed);
    trimmed = `${looksLocal ? 'http' : 'https'}://${trimmed}`;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Địa chỉ URL không hợp lệ.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ giao thức http:// hoặc https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL không được chứa thông tin tài khoản hoặc mật khẩu.');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('Vui lòng chỉ nhập địa chỉ gốc (không gồm query hoặc #hash).');
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath === '' ? '' : cleanPath}`;
}

/**
 * Extracts "(1)" .. "(5+)" unread count prefix from web tab document.title.
 */
function extractUnreadBadge(title) {
  if (typeof title !== 'string') return '';
  const match = title.trim().match(/^\((\d+\+?)\)\s+/);
  return match ? match[1] : '';
}

function isSameOriginBlobUrl(targetUrl, appUrl) {
  if (typeof targetUrl !== 'string' || !targetUrl.startsWith('blob:') || !appUrl) {
    return false;
  }
  try {
    const inner = new URL(targetUrl.slice(5));
    if (inner.protocol !== 'http:' && inner.protocol !== 'https:') {
      return false;
    }
    const app = new URL(appUrl);
    return inner.origin === app.origin;
  } catch {
    return false;
  }
}

// Reject a missing server entry point without treating normal in-app 404s as outages.
function isServerAddressError(statusCode) {
  return statusCode === 404 || (statusCode >= 500 && statusCode < 600);
}

function isRetryableServerStatus(statusCode) {
  return (
    statusCode === 500 ||
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504
  );
}

/**
 * Classifies navigation targets from the web view:
 * - same-origin: main Martech Web origin -> stay inside main window or in-app popup
 * - preview-popup: about:blank (opened from app origin) or same-origin blob: preview (e.g. Zalo PDF viewer)
 * - oauth-popup: Facebook / Google / TikTok / Zalo OAuth -> allow inside popup window
 * - external: normal http(s) links -> open in user's default browser
 * - deny: unsafe schemes
 */
function classifyNavigation(targetUrl, appUrl, options = {}) {
  if (options.allowBlankForAppOrigin && targetUrl === 'about:blank') {
    return 'preview-popup';
  }
  if (isSameOriginBlobUrl(targetUrl, appUrl)) {
    return 'preview-popup';
  }

  let target;
  try {
    target = new URL(targetUrl);
  } catch {
    return 'deny';
  }

  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return 'deny';
  }

  if (appUrl) {
    try {
      const app = new URL(appUrl);
      if (target.origin === app.origin) {
        return 'same-origin';
      }
    } catch {
      // Ignore malformed appUrl and fall through.
    }
  }

  if (isOAuthUrl(target)) {
    return 'oauth-popup';
  }

  return 'external';
}

module.exports = {
  normalizeAppUrl,
  extractUnreadBadge,
  isSameOriginBlobUrl,
  isRetryableServerStatus,
  isServerAddressError,
  isOAuthUrl,
  classifyNavigation,
};
