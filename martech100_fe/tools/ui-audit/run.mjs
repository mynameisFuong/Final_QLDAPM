import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

// Install Playwright separately if desired; no credentials belong in this file.
const pw = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const phase = process.argv.find(v => v.startsWith('--phase='))?.split('=')[1] ?? 'before';
const publicOnly = process.argv.includes('--public');
const baseURL = process.env.AUDIT_BASE_URL ?? 'http://localhost:3000';
const session = process.env.AUDIT_STORAGE_STATE ?? path.join(os.tmpdir(), 'martech-ui-audit-session.json');
const output = path.resolve('artifacts/ui-audit', phase);
await fs.mkdir(output, { recursive: true });
const widths = [1920, 1440, 1280, 1024, 900, 768, 430, 390, 375, 320];
async function findPages(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name !== 'api') result.push(...await findPages(path.join(dir, entry.name)));
    if (entry.isFile() && entry.name === 'page.tsx') result.push(path.join(dir, entry.name));
  }
  return result;
}
const routes = (await findPages('src/app')).map(file => '/' + path.relative('src/app', path.dirname(file))
  .split(path.sep).filter(v => v && !v.startsWith('(')).join('/'));
const publicRoutes = ['/login', '/register', '/about', '/terms', '/privacy'];
const selectedRoutes = process.env.AUDIT_ROUTES?.split(',');
const staticRoutes = (publicOnly ? publicRoutes : routes.filter(v => !v.includes('[') && !publicRoutes.includes(v)))
  .filter(route => !selectedRoutes || selectedRoutes.includes(route));
const resultFile = path.join(output, publicOnly ? 'results-public.json' : 'results.json');
const previous = selectedRoutes ? await fs.readFile(resultFile, 'utf8').then(JSON.parse).catch(() => ({ results: [] })) : { results: [] };
const results = [...new Map(previous.results.map(result => [`${result.engine}:${result.route}:${result.width ?? 'error'}`, result])).values()]
  .filter(result => !staticRoutes.includes(result.route));
const discovered = new Set();
const engines = process.env.AUDIT_ENGINES?.split(',') ?? ['chromium', 'webkit'];
for (const engine of engines) {
  const browser = await pw[engine].launch({ headless: true, ...(engine === 'chromium' && process.env.AUDIT_CHROME ? { channel: 'chrome' } : {}) });
  const context = await browser.newContext({ ...(publicOnly ? {} : { storageState: session }), reducedMotion: 'reduce' });
  const blocked = [];
  await context.route('**/*', async route => {
    const request = route.request();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
      blocked.push({ method: request.method(), url: new URL(request.url()).pathname });
      await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ message: 'UI audit: mutation blocked', error: 'UI audit: mutation blocked' }) });
    } else await route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  let errors = [], apiErrors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400 && response.url().includes('/api/')) apiErrors.push({ status: response.status(), path: new URL(response.url()).pathname }); });
  page.on('requestfailed', request => { if (request.url().includes('/api/')) apiErrors.push({ status: 0, path: new URL(request.url()).pathname, error: request.failure()?.errorText }); });
  const queue = [...staticRoutes];
  for (const route of queue) {
    errors = []; apiErrors = [];
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(baseURL + route, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForTimeout(1100);
      if (!publicOnly && new URL(page.url()).pathname === '/login') throw new Error('Authentication unavailable for protected route');
      const links = await page.locator('a[href]').evaluateAll(elements => elements.map(el => el.getAttribute('href')));
      for (const link of links) {
        if (!link?.startsWith('/') || link.startsWith('/api/')) continue;
        const pathname = link.split(/[?#]/)[0];
        if (routes.includes(pathname)) continue;
        if (routes.some(pattern => pattern.includes('[') && new RegExp('^' + pattern.replace(/\[[^\]]+\]/g, '[^/]+') + '$').test(pathname))) discovered.add(pathname);
      }
      for (const width of widths) {
        await page.setViewportSize({ width, height: width <= 430 ? 844 : 900 });
        await page.waitForTimeout(180);
        const name = `${engine}-${route.replaceAll('/', '_') || 'root'}-${width}`;
        const screenshot = `${name}.png`;
        await page.screenshot({ path: path.join(output, screenshot), fullPage: true, animations: 'disabled', timeout: 20000 });
        const geometry = await page.evaluate(() => {
          const w = document.documentElement.clientWidth;
          const overflow = [...document.querySelectorAll('main *, header *, form *')].filter(el => {
            const box = el.getBoundingClientRect();
            if (!box.width || !box.height || getComputedStyle(el).position === 'fixed') return false;
            if (box.right <= w + 2 && box.left >= -2) return false;
            let parent = el.parentElement;
            while (parent && parent !== document.body) {
              const style = getComputedStyle(parent);
              if (['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX)) return false;
              parent = parent.parentElement;
            }
            return true;
          }).slice(0, 12).map(el => ({ tag: el.tagName, text: el.textContent?.trim().slice(0, 100), className: el.getAttribute('class') }));
          const unnamed = [...document.querySelectorAll('button,a,input,select,textarea')].filter(el => {
            const rect = el.getBoundingClientRect();
            if (!rect.width || !rect.height) return false;
            return !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.getAttribute('title') && !el.textContent?.trim() && !el.getAttribute('placeholder') && !el.labels?.length;
          }).map(el => ({ tag: el.tagName, className: el.getAttribute('class') })).slice(0, 12);
          return { pageOverflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - w, overflow, unnamed };
        });
        results.push({ engine, route, actualRoute: new URL(page.url()).pathname, width, screenshot, ...geometry, errors: [...new Set(errors)], apiErrors: [...new Map(apiErrors.map(e => [JSON.stringify(e), e])).values()] });
      }
      console.log(`${phase}: ${engine} ${route}: 10 viewports`);
    } catch (error) { results.push({ engine, route, error: error.message }); console.log(`${engine} ${route}: ${error.message}`); }
    for (const dynamic of discovered) if (!queue.includes(dynamic) && !publicOnly) queue.push(dynamic);
    await fs.writeFile(resultFile, JSON.stringify({ results, blocked, discovered: [...discovered], unresolvedDynamicRoutes: routes.filter(v => v.includes('[')) }, null, 2));
  }
  await context.unrouteAll({ behavior: 'ignoreErrors' });
  await browser.close();
}
console.log(`Saved ${results.length} checks to ${output}`);
