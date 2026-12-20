'use strict';

/**
 * Normalizes an API prefix like "api/v1" or "/api/v1/" into "/api/v1".
 * Falls back to "/api/v1" if empty.
 */
function normalizePrefix(prefix) {
  const cleaned = String(prefix ?? 'api/v1').replace(/^\/+|\/+$/g, '');
  return `/${cleaned || 'api/v1'}`;
}

/**
 * Extracts and normalizes the request pathname from a raw Node req.url.
 */
function parsePathname(rawUrl) {
  const raw = String(rawUrl ?? '/');
  const qIndex = raw.indexOf('?');
  const pathOnly = qIndex === -1 ? raw : raw.slice(0, qIndex);
  return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
}

function isFrontendAdminPath(pathname) {
  return pathname === '/admin/users' || pathname.startsWith('/admin/users/');
}

/**
 * Routes `/api/v1` (or configured `apiPrefix`) and `/admin` (AdminJS,
 * excluding Next.js `/admin/users*` pages) to NestJS;
 * all page routes, Next static assets, and Next BFF `/api/*` routes go to Next.js.
 */
function isBackendPath(pathname, apiPrefix = 'api/v1') {
  if (isFrontendAdminPath(pathname)) return false;
  const prefix = normalizePrefix(apiPrefix);
  return (
    pathname === prefix ||
    pathname.startsWith(`${prefix}/`) ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  );
}

module.exports = {
  normalizePrefix,
  parsePathname,
  isBackendPath,
};
