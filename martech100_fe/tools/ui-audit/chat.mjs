import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const pw = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const phase = process.argv.find(v => v.startsWith('--phase='))?.split('=')[1] ?? 'after';
const base = process.env.AUDIT_BASE_URL ?? 'http://localhost:3000';
const output = path.resolve('artifacts/ui-audit', phase, 'chat');
await fs.mkdir(output, { recursive: true });
const widths = [1920, 1440, 1280, 1024, 900, 768, 430, 390, 375, 320];
const results = [], blocked = [], limitations = [];
const demoName = 'Khách kiểm thử UI với tên dài để kiểm tra bố cục';
const facebookFixture = {
  conversations: [{ id: 'ui-audit-thread', threadId: 'ui-audit-thread', updatedTime: '2026-10-14T08:00:00Z', messageCount: 1, unreadCount: 0,
    customer: { id: 'ui-audit-customer', customerId: 'ui-audit-customer', name: demoName, tags: [] },
    page: { id: 'ui-audit-page', rowId: 'ui-audit-page', name: 'Fanpage kiểm thử giao diện' },
    messages: [{ id: 'ui-audit-message', message: 'Nội dung kiểm thử hiển thị; không gửi đến khách hàng.', createdTime: '2026-10-14T08:00:00Z', from: { id: 'ui-audit-customer', name: demoName }, isFromPage: false }] }],
  pages: [{ id: 'ui-audit-page', name: 'Fanpage kiểm thử giao diện' }], warnings: [],
};
function connectedFixture(value) {
  if (Array.isArray(value)) return value.map(connectedFixture);
  if (!value || typeof value !== 'object') return value;
  const result = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'connected' ? true : connectedFixture(item)]));
  if (typeof result.accountId === 'string') {
    result.connected = true;
    if ('status' in result) result.status = 'connected';
  }
  return result;
}
async function reachable(locator) {
  assert(await locator.isVisible(), 'Control is not visible');
  const box = await locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 12));
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: innerWidth, height: innerHeight, hit: hit === el || el.contains(hit) };
  });
  assert(box.left >= -1 && box.right <= box.width + 1 && box.top >= -1 && box.bottom <= box.height + 1 && box.hit,
    `Control outside viewport or clipped: ${JSON.stringify(box)}`);
}
for (const engine of process.env.AUDIT_ENGINES?.split(',') ?? ['chromium', 'webkit']) {
  const browser = await pw[engine].launch({ headless: true });
  for (const scenario of ['zalo-real', 'zalo-connected-fixture', 'facebook-fixture']) {
    const context = await browser.newContext({ storageState: process.env.AUDIT_STORAGE_STATE ?? path.join(os.tmpdir(), 'martech-ui-audit-session.json'), reducedMotion: 'reduce', hasTouch: true });
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        blocked.push({ engine, scenario, method: request.method(), path: url.pathname });
        await route.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"Audit: mutation blocked"}' });
      } else if (scenario === 'facebook-fixture' && url.pathname === '/api/facebook/inbox') {
        await route.fulfill({ json: facebookFixture });
      } else if (scenario === 'facebook-fixture' && url.pathname.includes('/api/facebook/inbox/conversations/')) {
        await route.fulfill({ json: { messages: facebookFixture.conversations[0].messages, hasMore: false } });
      } else if (scenario === 'zalo-connected-fixture' && url.pathname === '/api/zalo/inbox/stream') {
        await route.fulfill({ contentType: 'text/event-stream', body: ': UI audit connected fixture\n\n' });
      } else if (scenario === 'zalo-connected-fixture' && (['/api/zalo/inbox', '/api/zalo/inbox/accounts'].includes(url.pathname) || url.pathname.startsWith('/api/zalo/inbox/conversations/'))) {
        const response = await route.fetch();
        await route.fulfill({ response, json: connectedFixture(await response.json()) });
      } else await route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const check = async (width, name, action) => {
      try { await action(); results.push({ engine, scenario, width, name, passed: true }); }
      catch (error) { results.push({ engine, scenario, width, name, passed: false, error: error.message }); }
      finally { await page.keyboard.press('Escape').catch(() => {}); }
    };
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base + (scenario.startsWith('zalo') ? '/workspace/zalo' : '/inbox'));
      await page.waitForTimeout(900);
      const row = scenario.startsWith('zalo') ? page.locator('button[class*="w-full"][class*="text-left"][class*="p-3.5"]').first() : page.getByRole('button', { name: new RegExp(demoName) }).first();
      try { await row.waitFor({ state: 'visible', timeout: 20000 }); }
      catch (error) {
        results.push({ engine, scenario, width, name: 'conversation-list-visible', passed: false, error: error.message });
        await page.screenshot({ path: path.join(output, `${engine}-${scenario}-${width}-setup.png`), fullPage: true });
        await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ results, blocked, limitations }, null, 2));
        continue;
      }
      await page.screenshot({ path: path.join(output, `${engine}-${scenario}-${width}-list.png`), fullPage: true });
      try {
        await row.click();
        results.push({ engine, scenario, width, name: 'conversation-list-selection', passed: true });
      } catch (error) {
        results.push({ engine, scenario, width, name: 'conversation-list-selection', passed: false, error: error.message });
        await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ results, blocked, limitations }, null, 2));
        continue;
      }
      const textarea = page.getByRole('textbox', { name: 'Nội dung tin nhắn', exact: true });
      await textarea.waitFor({ state: 'visible' });
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(output, `${engine}-${scenario}-${width}-chat.png`), fullPage: true });
      await check(width, 'composer-visible-and-editable', async () => {
        await reachable(textarea);
        await textarea.fill('Bản nháp audit — không gửi');
        assert.equal(await textarea.inputValue(), 'Bản nháp audit — không gửi');
        await textarea.fill('');
        await page.waitForTimeout(80);
        assert(await textarea.evaluate(element => element.scrollHeight <= element.clientHeight + 2), 'Empty composer placeholder must fit after opening/resizing');
        await reachable(page.getByRole('button', { name: 'Gửi tin nhắn', exact: true }));
      });
      await check(width, 'chat-controls-fit', async () => {
        assert((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 2);
        const menu = page.getByRole('button', { name: scenario.startsWith('zalo') ? 'Thêm thao tác' : 'Tùy chọn khác', exact: true }).first();
        if (await menu.isVisible()) {
          await menu.click();
          const popup = page.locator('[data-anchored-popover]').first();
          if (await popup.count()) await reachable(popup);
          else await reachable(page.locator('[role="menu"]').first());
          await page.screenshot({ path: path.join(output, `${engine}-${scenario}-${width}-menu.png`) });
        }
      });
      if (scenario !== 'zalo-real' || await page.getByRole('button', { name: 'Biểu tượng cảm xúc', exact: true }).isEnabled()) await check(width, 'emoji-opens-inserts-and-dismisses', async () => {
        const trigger = page.getByRole('button', { name: scenario.startsWith('zalo') ? 'Biểu tượng cảm xúc' : 'Chèn biểu tượng cảm xúc', exact: true });
        await reachable(trigger);
        await trigger.click();
        const insert = page.getByRole('button', { name: 'Chèn 😀', exact: true });
        await reachable(insert);
        await insert.click();
        assert((await textarea.inputValue()).includes('😀'));
        await textarea.fill('');
        await page.keyboard.press('Escape');
        assert(!(await insert.isVisible()));
      });
      if (scenario === 'facebook-fixture') await check(width, 'mobile-attachments-remain-available', async () => {
        await reachable(page.getByRole('button', { name: 'Đính kèm tệp', exact: true }));
        await reachable(page.getByRole('button', { name: 'Gửi ảnh', exact: true }));
      });
      if (scenario === 'zalo-connected-fixture' || (scenario === 'zalo-real' && await page.getByRole('button', { name: 'Sticker', exact: true }).isEnabled())) await check(width, 'stickers-remain-available', async () => {
        const trigger = page.getByRole('button', { name: 'Sticker', exact: true });
        await trigger.click();
        await reachable(page.getByRole('listbox', { name: 'Sticker biểu cảm' }));
        await page.screenshot({ path: path.join(output, `${engine}-${scenario}-${width}-stickers.png`) });
        await page.keyboard.press('Escape');
        assert(!(await page.getByRole('listbox', { name: 'Sticker biểu cảm' }).isVisible()));
      });
      if (scenario.startsWith('zalo')) await check(width, 'message-actions-open-without-writing', async () => {
        const summary = page.locator('summary[aria-label="Thao tác tin nhắn"]').last();
        if (!await summary.count()) return;
        await summary.click();
        assert(await summary.locator('..').locator('button').count() > 0);
        await summary.click();
      });
      if (width < (scenario.startsWith('zalo') ? 1024 : 768)) {
        await check(width, 'keyboard-sized-viewport-keeps-composer', async () => {
          await page.setViewportSize({ width, height: 440 });
          await textarea.focus();
          await page.waitForTimeout(120);
          await reachable(textarea);
          await reachable(page.getByRole('button', { name: 'Gửi tin nhắn', exact: true }));
          await page.screenshot({ path: path.join(output, `${engine}-${scenario}-${width}-keyboard.png`) });
          await page.setViewportSize({ width, height: 844 });
        });
        await page.setViewportSize({ width, height: 844 });
        await check(width, 'mobile-back-to-list', async () => {
          await page.getByRole('button', { name: scenario.startsWith('zalo') ? 'Quay lại danh sách hội thoại' : 'Quay lại danh sách', exact: true }).click();
          assert(!(await textarea.isVisible()), 'Back must show only the conversation list');
          assert(await row.isVisible());
        });
      }
    }
    if (scenario === 'zalo-connected-fixture') limitations.push('Additional Zalo fixture forces connected state only in intercepted GET responses and disables live SSE updates; no backend state is changed.');
    if (scenario === 'facebook-fixture') limitations.push('Facebook chat uses clearly named synthetic records because this local account has no Facebook conversations.');
    console.log(`${phase}: ${engine} ${scenario}: ${widths.length} viewports`);
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
    await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ results, blocked, limitations: [...new Set(limitations)] }, null, 2));
  }
  const groupContext = await browser.newContext({ storageState: process.env.AUDIT_STORAGE_STATE ?? path.join(os.tmpdir(), 'martech-ui-audit-session.json'), reducedMotion: 'reduce', hasTouch: true });
  await groupContext.route('**/*', async route => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) {
      blocked.push({ engine, scenario: 'zalo-group-real', method: route.request().method(), path: new URL(route.request().url()).pathname });
      await route.fulfill({ status: 409, json: { error: 'Audit: mutation blocked' } });
    } else await route.continue();
  });
  const groupData = await groupContext.request.get(base + '/api/zalo/inbox').then(response => response.json());
  const group = groupData.conversations?.find(conversation => conversation.threadType === 'GROUP');
  if (group) {
    const groupPage = await groupContext.newPage();
    groupPage.setDefaultTimeout(6000);
    for (const width of widths) {
      await groupPage.setViewportSize({ width, height: 844 });
      await groupPage.goto(base + '/workspace/zalo?conversation=' + encodeURIComponent(group.conversationId));
      try {
        await groupPage.getByRole('button', { name: 'Thêm thành viên', exact: true }).click();
        const popup = groupPage.locator('[data-anchored-popover]').filter({ has: groupPage.getByPlaceholder('Số điện thoại Zalo') });
        await reachable(popup);
        await reachable(groupPage.getByPlaceholder('Số điện thoại Zalo'));
        await groupPage.screenshot({ path: path.join(output, `${engine}-zalo-group-${width}-member-form.png`) });
        await groupPage.keyboard.press('Escape');
        assert(!(await popup.isVisible()));
        results.push({ engine, scenario: 'zalo-group-real', width, name: 'group-member-popup-is-bounded-and-dismissible', passed: true });
      } catch (error) {
        results.push({ engine, scenario: 'zalo-group-real', width, name: 'group-member-popup-is-bounded-and-dismissible', passed: false, error: error.message });
      }
    }
  } else limitations.push('No real Zalo group was available for the add-member popup.');
  await groupContext.unrouteAll({ behavior: 'ignoreErrors' });
  await groupContext.close();
  await browser.close();
  await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({ results, blocked, limitations: [...new Set(limitations)] }, null, 2));
}
console.log(`${results.filter(r => r.passed).length}/${results.length} chat assertions passed; no sends attempted`);
if (phase === 'after' && results.some(r => !r.passed)) process.exitCode = 1;
