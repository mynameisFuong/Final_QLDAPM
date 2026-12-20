'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');
const {
  isBackendPath,
  normalizePrefix,
  parsePathname,
} = require('./server-routing');

const rootDir = __dirname;
const backendDir = path.join(rootDir, 'martech100_be');
const frontendDir = path.join(rootDir, 'martech100_fe');
const beRequire = createRequire(path.join(backendDir, 'package.json'));
const dotenv = beRequire('dotenv');
const dotenvExpand = beRequire('dotenv-expand');
const dev =
  process.argv.includes('--dev') || process.env.NODE_ENV === 'development';

function loadPrecheckEnv() {
  const merged = {};
  for (const candidate of [
    path.join(backendDir, '.env'),
    path.join(rootDir, '.env'),
  ]) {
    if (!fs.existsSync(candidate)) continue;
    Object.assign(merged, dotenv.parse(fs.readFileSync(candidate, 'utf8')));
  }
  const processEnvCopy = { ...process.env };
  const expanded = dotenvExpand.expand({
    parsed: merged,
    processEnv: processEnvCopy,
  });
  return { ...(expanded.parsed ?? merged), ...processEnvCopy };
}

async function main() {
  const precheckEnv = loadPrecheckEnv();
  const rawApiPrefix = precheckEnv.API_PREFIX ?? 'api/v1';
  const allowCustomApiPrefix =
    precheckEnv.ALLOW_CUSTOM_API_PREFIX === 'true';
  const precheckPrefix = normalizePrefix(rawApiPrefix);
  if (!allowCustomApiPrefix && precheckPrefix !== '/api/v1') {
    throw new Error(
      `Unsupported API_PREFIX="${rawApiPrefix}" (normalized "${precheckPrefix}") in unified single-process mode: frontend clients currently target "/api/v1". Set API_PREFIX=api/v1 or set ALLOW_CUSTOM_API_PREFIX=true to override.`,
    );
  }

  // Keep relative backend paths (uploads/inbox, python/tiktok_*.py, .env) aligned
  // with standalone martech100_be behavior before booting NestJS.
  process.chdir(backendDir);

  const { createBackendApp } = require(
    path.join(backendDir, 'dist', 'bootstrap'),
  );
  // server.js orchestrates graceful HTTP draining before tearing down NestJS,
  // so disable NestJS's own SIGTERM/SIGINT listeners to prevent double teardown.
  const backend = await createBackendApp({
    enableShutdownHooks: false,
    expectedApiPrefix: allowCustomApiPrefix ? undefined : '/api/v1',
  });

  const port = Number(process.env.PORT) || backend.port || 3030;
  const hostname = process.env.HOSTNAME || '0.0.0.0';

  const inProcessBackendUrl = `http://127.0.0.1:${port}`;
  if (process.env.PRESERVE_BACKEND_API_URL !== 'true') {
    if (
      process.env.BACKEND_API_URL &&
      process.env.BACKEND_API_URL !== inProcessBackendUrl
    ) {
      console.warn(
        `[martech100] Overriding BACKEND_API_URL (${process.env.BACKEND_API_URL}) -> ${inProcessBackendUrl} for single-process mode (set PRESERVE_BACKEND_API_URL=true to keep custom value).`,
      );
    }
    process.env.BACKEND_API_URL = inProcessBackendUrl;
  }

  const feRequire = createRequire(path.join(frontendDir, 'package.json'));
  const next = feRequire('next');
  const nextApp = next({ dev, dir: frontendDir, hostname, port });
  const nextHandler = nextApp.getRequestHandler();
  await nextApp.prepare();

  const server = http.createServer((req, res) => {
    const pathname = parsePathname(req.url);
    if (isBackendPath(pathname, backend.apiPrefix)) {
      backend.expressApp(req, res);
      return;
    }
    void nextHandler(req, res);
  });

  // Disable Node's default 5-minute requestTimeout so long-lived SSE streams
  // and large YouTube/TikTok uploads are not cut off mid-flight.
  server.requestTimeout = 0;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  if (dev && typeof nextApp.getUpgradeHandler === 'function') {
    const upgradeHandler = nextApp.getUpgradeHandler();
    server.on('upgrade', (req, socket, head) => {
      upgradeHandler(req, socket, head);
    });
  }

  let closing = false;
  async function shutdown(signal) {
    if (closing) return;
    closing = true;
    console.log(`[martech100] Received ${signal}, shutting down cleanly...`);

    const hardTimeoutMs = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 12_000;
    const hardTimer = setTimeout(() => {
      console.error(
        `[martech100] Shutdown timed out after ${hardTimeoutMs}ms, forcing exit.`,
      );
      process.exit(1);
    }, hardTimeoutMs);
    hardTimer.unref();

    const serverClosed = new Promise((resolve) => server.close(() => resolve()));
    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }

    // Allow brief draining of normal in-flight REST requests, then force-close
    // persistent SSE streams so server.close() never blocks backend teardown.
    const drainGraceMs = 2_000;
    const drainTimer = setTimeout(() => {
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    }, drainGraceMs);
    drainTimer.unref();

    await Promise.race([
      serverClosed,
      new Promise((resolve) => setTimeout(resolve, drainGraceMs + 1_000)),
    ]);
    clearTimeout(drainTimer);

    if (typeof nextApp.close === 'function') {
      await Promise.resolve(nextApp.close()).catch((err) => {
        console.error('[martech100] Frontend shutdown error:', err);
      });
    }
    await backend.app.close().catch((err) => {
      console.error('[martech100] Backend shutdown error:', err);
    });

    clearTimeout(hardTimer);
    process.exit(0);
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, hostname, () => {
      server.off('error', reject);
      resolve();
    });
  });

  console.log(
    `[martech100] Single-process server ready on http://${hostname}:${port} (API: /${backend.apiPrefix.replace(/^\/+|\/+$/g, '')}, Admin: /admin)`,
  );
}

main().catch((err) => {
  console.error('[martech100] Fatal startup error:', err);
  process.exit(1);
});
