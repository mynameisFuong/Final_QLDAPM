'use strict';

const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const DEFAULT_SETTINGS = {
  appUrl: null,
  minimizeToTray: true,
  windowBounds: null,
};

function readSettings(filePath) {
  if (!existsSync(filePath)) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!raw || typeof raw !== 'object') {
      return { ...DEFAULT_SETTINGS };
    }
    return {
      appUrl: typeof raw.appUrl === 'string' && raw.appUrl ? raw.appUrl : null,
      minimizeToTray:
        typeof raw.minimizeToTray === 'boolean' ? raw.minimizeToTray : true,
      windowBounds:
        raw.windowBounds &&
        typeof raw.windowBounds === 'object' &&
        Number.isFinite(raw.windowBounds.width) &&
        Number.isFinite(raw.windowBounds.height)
          ? raw.windowBounds
          : null,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(filePath, partial) {
  const current = readSettings(filePath);
  const next = { ...current, ...partial };
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  writeFileSync(filePath, JSON.stringify(next, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return next;
}

module.exports = {
  DEFAULT_SETTINGS,
  readSettings,
  writeSettings,
};
