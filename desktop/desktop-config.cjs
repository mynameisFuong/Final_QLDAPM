'use strict';

const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { normalizeAppUrl } = require('./url-policy.cjs');

function writeDesktopBuildConfig(
  outputDir = path.join(__dirname, 'build-config'),
  rawEnvUrl = process.env.MARTECH_DESKTOP_APP_URL ??
    process.env.MARTECH_DESKTOP_BACKEND_URL,
) {
  const configured = typeof rawEnvUrl === 'string' ? rawEnvUrl.trim() : '';
  const appUrl = configured ? normalizeAppUrl(configured) : null;

  mkdirSync(outputDir, { recursive: true });
  const target = path.join(outputDir, 'desktop-config.json');
  writeFileSync(target, JSON.stringify({ appUrl }, null, 2));
  return { appUrl, target };
}

if (require.main === module) {
  writeDesktopBuildConfig();
}

module.exports = { writeDesktopBuildConfig };
