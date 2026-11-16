import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const pw = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.AUDIT_BASE_URL ?? 'http://localhost:3000';
const phase = process.argv.find(v => v.startsWith('--phase='))?.split('=')[1] ?? 'after';
const output = path.resolve('artifacts/ui-audit', phase, 'forms');
await fs.mkdir(output, { recursive: true });
const results = [], blocked = [];
for (const engine of ['chromium', 'webkit']) {
  const browser = await pw[engine].launch({ headless: true });
  const context = await browser.newContext({ storageState: process.env.AUDIT_STORAGE_STATE ?? path.join(os.tmpdir(), 'martech-ui-audit-session.json'), reducedMotion: 'reduce' });
  await context.route('**/*', async route => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) {
      blocked.push(new URL(route.request().url()).pathname);
      await route.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"Audit: mutation blocked"}' });
    } else await route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const check = async (width, name, action) => {
    try { await action(); results.push({ engine, width, name, passed: true }); }
    catch (error) { results.push({ engine, width, name, passed: false, error: error.message }); }
  };
  for (const width of [1920, 1440, 1280, 1024, 900, 768, 430, 390, 375, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(base + '/settings?tab=system');
    await check(width, 'system-preferences-edit-without-saving', async () => {
      const timezone = page.getByRole('combobox', { name: 'Múi giờ' });
      const original = await timezone.inputValue();
      await timezone.selectOption(original === 'UTC' ? 'Asia/Ho_Chi_Minh' : 'UTC');
      assert(await page.getByRole('button', { name: 'Lưu thay đổi' }).isEnabled());
      await timezone.selectOption(original);
      assert((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 2);
      await page.screenshot({ path: path.join(output, `${engine}-preferences-${width}.png`), fullPage: true });
    });
    await page.goto(base + '/settings?tab=organizations');
    await check(width, 'organization-required-field-validation', async () => {
      const name = page.getByPlaceholder('Tên tổ chức', { exact: true });
      await name.waitFor({ state: 'visible' });
      const form = name.locator('..');
      assert.equal(await form.evaluate(element => element.checkValidity()), false);
      const previous = blocked.length;
      await page.getByRole('button', { name: 'Tạo tổ chức', exact: true }).click();
      assert.equal(blocked.length, previous, 'An empty organization name must not submit');
      assert.equal(await name.evaluate(element => element.validity.valueMissing), true);
      await page.screenshot({ path: path.join(output, `${engine}-organization-${width}.png`), fullPage: true });
    });
    if (width < 640) {
      await page.goto(base + '/workspace/facebook');
      await check(width, 'mobile-global-search', async () => {
        await page.getByRole('button', { name: 'Mở tìm kiếm' }).click();
        const field = page.getByRole('searchbox', { name: 'Tìm kiếm trong hệ thống' });
        await field.fill('UI audit');
        assert.equal(await field.inputValue(), 'UI audit');
        await field.fill('');
        await page.keyboard.press('Escape');
        assert(!(await field.isVisible()));
      });
    }
  }
  // The malformed API response must become an alert instead of a blank page.
  await context.route('**/api/organizations', route => route.fulfill({ json: { unexpected: true } }));
  await page.goto(base + '/settings?tab=organizations');
  await check(320, 'malformed-organization-response-is-recoverable', async () => {
    await page.getByRole('alert').filter({ hasText: 'Dữ liệu tổ chức' }).waitFor();
    assert(await page.locator('h1').isVisible());
  });
  await context.unrouteAll({ behavior: 'ignoreErrors' });
  await context.close();
  const publicContext = await browser.newContext();
  await publicContext.route('**/*', async route => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) await route.fulfill({ status: 409, json: { error: 'Audit: mutation blocked' } });
    else await route.continue();
  });
  const registration = await publicContext.newPage();
  await registration.setViewportSize({ width: 320, height: 844 });
  await registration.goto(base + '/register');
  await check(320, 'registration-empty-client-validation', async () => {
    await registration.getByRole('button', { name: /^Đăng ký|^Tạo tài khoản/ }).click();
    assert(await registration.locator('[aria-invalid="true"]').count() >= 3);
  });
  await publicContext.unrouteAll({ behavior: 'ignoreErrors' });
  await publicContext.close();
  await browser.close();
  await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ results, blocked }, null, 2));
}
console.log(`${results.filter(r => r.passed).length}/${results.length} form checks passed; no saves attempted`);
if (results.some(r => !r.passed)) process.exitCode = 1;
