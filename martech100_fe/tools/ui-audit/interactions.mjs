import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const pw = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const phase = process.argv.find(v => v.startsWith('--phase='))?.split('=')[1] ?? 'after';
const base = process.env.AUDIT_BASE_URL ?? 'http://localhost:3000';
const output = path.resolve('artifacts/ui-audit', phase, 'interactions');
await fs.mkdir(output, { recursive: true });
const widths = [1920, 1440, 1280, 1024, 900, 768, 430, 390, 375, 320];
const results = [];
const blocked = [];
let activePage;
async function check(engine, width, name, action) {
  try { await action(); results.push({ engine, width, name, passed: true }); }
  catch (error) { results.push({ engine, width, name, passed: false, error: error.message }); }
  finally { await activePage?.keyboard.press('Escape').catch(() => {}); }
}
async function insideViewport(locator) {
  assert(await locator.isVisible(), 'Control must be visible');
  const geometry = await locator.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(innerWidth - 1, rect.left + rect.width / 2));
    const y = Math.max(0, Math.min(innerHeight - 1, rect.top + Math.min(rect.height / 2, 16)));
    const target = document.elementFromPoint(x, y);
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: innerWidth, height: innerHeight, reachable: target === el || el.contains(target) };
  });
  assert(geometry.left >= -1 && geometry.right <= geometry.width + 1 && geometry.top >= -1 && geometry.bottom <= geometry.height + 1,
    `Outside viewport: ${JSON.stringify(geometry)}`);
  assert(geometry.reachable, 'Control is covered or clipped');
}
for (const engine of process.env.AUDIT_ENGINES?.split(',') ?? ['chromium', 'webkit']) {
  const browser = await pw[engine].launch({ headless: true });
  const publicContext = await browser.newContext({ reducedMotion: 'reduce' });
  const login = await publicContext.newPage();
  activePage = login;
  await login.goto(base + '/login');
  for (const width of widths) {
    await login.setViewportSize({ width, height: 844 });
    await check(engine, width, 'login-empty-validation', async () => {
      await login.getByRole('button', { name: /^Đăng nhập/ }).click();
      assert(await login.getByText('Vui lòng nhập tài khoản.', { exact: true }).isVisible());
      assert(await login.getByText('Vui lòng nhập mật khẩu.', { exact: true }).isVisible());
      await insideViewport(login.getByRole('button', { name: /^Đăng nhập/ }));
    });
    await check(engine, width, 'password-visibility', async () => {
      const password = login.locator('#password');
      const toggle = login.getByRole('button', { name: /Hiện mật khẩu|Ẩn mật khẩu|Hiển thị mật khẩu/ });
      await toggle.click();
      assert.equal(await password.getAttribute('type'), 'text');
      await toggle.click();
      assert.equal(await password.getAttribute('type'), 'password');
    });
  }
  await publicContext.close();
  if (!process.argv.includes('--public')) {
    const context = await browser.newContext({ storageState: process.env.AUDIT_STORAGE_STATE ?? path.join(os.tmpdir(), 'martech-ui-audit-session.json'), reducedMotion: 'reduce' });
    await context.route('**/*', async route => {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) {
        blocked.push({ engine, method: route.request().method(), path: new URL(route.request().url()).pathname });
        await route.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"Audit: mutation blocked","message":"Audit: mutation blocked"}' });
      } else await route.continue();
    });
    const page = await context.newPage();
    activePage = page;
    page.setDefaultTimeout(5000);
    for (const route of ['/workspace/facebook', '/inbox', '/workspace/zalo', '/workspace/zalo/contacts', '/workspace/zalo/journal', '/workspace/zalo/reports', '/workspace/zalo/customers', '/admin/users', '/settings']) {
      await page.goto(base + route, { timeout: 90000 });
      await page.waitForTimeout(800);
      assert(!page.url().includes('/login'), 'Session unavailable');
      for (const width of widths) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(120);
        const prefix = `${route}-${width}`;
        const notification = page.getByRole('button', { name: /^Thông báo/ });
        if (await notification.count()) await check(engine, width, `${route}:notifications-menu`, async () => {
          await notification.click();
          const popup = page.locator('[data-anchored-popover]').filter({ hasText: 'Thông báo' }).first();
          const legacy = page.locator('div.absolute.right-0.top-11').first();
          const menu = await popup.count() ? popup : legacy;
          await insideViewport(menu);
          await page.screenshot({ path: path.join(output, `${engine}-${prefix.replaceAll('/', '_')}-notifications.png`) });
          await page.keyboard.press('Escape');
          assert(!(await menu.isVisible()), 'Escape must close notification popup');
        });
        if (await page.getByRole('button', { name: 'Mở thanh điều hướng' }).isVisible().catch(() => false)) await check(engine, width, `${route}:mobile-navigation`, async () => {
          await page.getByRole('button', { name: 'Mở thanh điều hướng' }).click();
          const drawer = page.locator('[aria-label="Điều hướng workspace"]');
          assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden', 'Drawer must lock background scroll');
          assert(await drawer.isVisible(), 'Drawer must be an accessible modal');
          await page.keyboard.press('Escape');
          assert(!(await drawer.isVisible()));
        });
        // Open menus only. Selecting an option that writes customer data is deliberately excluded.
        if (route === '/inbox' || route === '/workspace/zalo') {
          const trigger = page.getByRole('button', { name: 'Tùy chọn khác', exact: true });
          if (await trigger.isVisible().catch(() => false)) await check(engine, width, `${route}:conversation-menu`, async () => {
            await trigger.click();
            await insideViewport(page.getByRole('menu', { name: 'Tùy chọn hội thoại' }));
            await page.keyboard.press('Escape');
          });
        }
      }
      console.log(`${phase}: ${engine} interactions ${route}`);
      await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ results, blocked }, null, 2));
    }
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base + '/workspace/zalo/overview');
      await check(engine, width, 'client-route-navigation-and-drawer-dismissal', async () => {
        const toggle = page.getByRole('button', { name: 'Mở thanh điều hướng' });
        if (await toggle.isVisible()) await toggle.click();
        await page.locator('a[href="/workspace/zalo/contacts"]:visible').first().click();
        await page.waitForURL('**/workspace/zalo/contacts');
        await page.getByRole('heading', { name: /Danh bạ/ }).first().waitFor();
        assert(!(await page.locator('[aria-label="Điều hướng workspace"]').isVisible()));
      });
    }
    await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ results, blocked }, null, 2));
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  }
  await browser.close();
  await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ results, blocked }, null, 2));
}
console.log(`${results.filter(r => r.passed).length}/${results.length} assertions passed; ${blocked.length} writes blocked`);
if (results.some(r => !r.passed) && phase === 'after') process.exitCode = 1;
