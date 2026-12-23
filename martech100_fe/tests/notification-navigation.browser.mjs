// Run with the frontend dev server on localhost:3030. API responses are isolated fixtures.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const accountId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const tags = ['MCI', 'GV', 'class', 'Solution', 'Tiềm năng', 'WORKSHOP'].map((name, index) => ({ id: `tag-${index}`, name, color: '#0055ff' }));
function conversation(id) {
  return { conversationId: id, threadId: id, threadType: 'USER', name: id === a ? 'Fixture A' : 'Fixture B', avatarUrl: null,
    lastMessage: 'Fixture message', lastMessageAt: '2026-11-06T00:00:00Z', needsReply: false, unreadCount: 0, pinnedAt: null, messageCount: 0,
    account: { accountId, name: 'Fixture nick', avatarUrl: null, status: 'connected' }, tags: [], messages: [] };
}
function facebookConversation(id) {
  return { id, threadId: id, updatedTime: '2026-11-06T00:00:00Z', messageCount: 0, unreadCount: 0, customer: { id, customerId: id, name: id === a ? 'Fixture A' : 'Fixture B', tags: [] }, page: { id: 'page-a', name: 'Fixture Page' }, messages: [] };
}
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
let receiptRequests = 0;
let tagFiltered = false;
async function setup(platform = "zalo", options = {}) {
  let catalogue = [...tags];
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => console.error('Browser error:', e.message));
  await page.addInitScript(() => localStorage.setItem('martech100:access_token', 'fixture-token'));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const path = url.pathname.replace('/api/v1/', '').replace('/api/', '');
    const json = value => route.fulfill({ json: value });
    if (path === 'users/me') return json({ id: 'fixture-user', username: 'fixture', email: 'fixture@example.test', role: 'admin' });
    if (path.includes('preferences')) return json({ language: 'vi', theme: 'dark' });
    if (path === 'organizations/me') return json(options.organization ? [{
      organization: { id: 'org-test', name: 'Fixture Org', createdAt: new Date().toISOString() }, role: 'ADMIN', systemRole: 'admin',
      members: [{ userId: 'fixture-user', username: 'fixture', email: null, role: 'ADMIN', systemRole: 'admin' }, { userId: 'other-user', username: 'Other member', email: null, role: 'MEMBER', systemRole: 'member' }],
    }] : []);
    if (path.includes('/members/other-user/zalo/tags')) return json([{ id: 'member-tag', name: 'Member only', color: '#ff0000' }]);
    if (path.includes('/members/other-user/zalo/conversations')) return json({ conversations: [{ ...conversation(a), conversationId: 'member-conversation', threadId: 'member-thread', name: 'Member thread' }] });
    if (path.startsWith('organizations')) return json([]);
    if (path === 'notifications/unread-count') return json({ count: 1 });
    if (path === 'notifications/conversation-counts') return json({ zalo: 1, facebook: 0 });
    if (path === 'notifications') return json([{ id: 'notice-b', type: 'INBOX_MESSAGE', title: 'Open Fixture B', body: 'Target outside first page', link: options.link ?? `/workspace/${platform === 'zalo' ? 'zalo' : 'facebook/inbox'}?conversation=${b}`, data: { source: 'ZALO' }, createdAt: new Date().toISOString(), readAt: null }]);
    if (path === 'notifications/notice-b/read') { receiptRequests++; return; } // deliberately never resolves
    if (path === 'facebook/inbox') return json({ conversations: [facebookConversation(a)], pages: [{ id: 'page-a', name: 'Fixture Page' }] });
    if (path === `inbox/conversations/${b}`) return json(facebookConversation(b));
    if (path === 'zalo/inbox/accounts') return json({ accounts: [{ accountId, connected: true, displayName: 'Fixture nick' }] });
    if (path.startsWith('inbox/zalo/tags/') && route.request().method() === 'DELETE') {
      catalogue = catalogue.filter(tag => tag.id !== path.split('/').at(-1));
      return json({ deleted: true });
    }
    if (path === 'inbox/unified/conversations') {
      return json({ conversations: [], accounts: [], tags: [], total: 0, totalAll: 0, unreadTotal: 0, unansweredTotal: 0, hasMore: false });
    }
    if (path === 'inbox/zalo/tags') {
      if (options.failedTags) return route.fulfill({ status: 503, json: { message: 'Fixture tags unavailable' } });
      return json(catalogue);
    }
    if (path === 'inbox/zalo/conversations') {
      if (options.slowList) await new Promise(resolve => setTimeout(resolve, 500));
      const filtered = url.searchParams.has('tagIds');
      if (filtered) tagFiltered = true;
      return json({ conversations: filtered ? [] : [conversation(a)], hasMore: false });
    }
    if (path === `inbox/zalo/conversations/${b}`) {
      if (options.missingTarget) return route.fulfill({ status: options.status ?? 404, json: { message: 'Fixture target is unavailable' } });
      return json(conversation(b));
    }
    if (path === `inbox/zalo/conversations/${a}`) return json(conversation(a));
    if (path.endsWith('/stream')) return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': fixture\n\n' });
    if (path.includes('/pins')) return json({ pins: [] });
    return json({});
  });
  return page;
}
try {
  await test('notification opens a different, unpaged conversation while read receipt is pending', async () => {
    const page = await setup();
    await page.goto(`http://localhost:3030/workspace/zalo?conversation=${a}`);
    await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Thông báo/ }).click();
    await page.getByRole('button', { name: /Open Fixture B/ }).click();
    await page.getByRole('button', { name: 'Mở thông tin Fixture B', exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('conversation'), b);
    assert.equal(receiptRequests, 1);
    await page.goBack();
    await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).waitFor();
    await page.close();
  });
  await test('full tag catalogue appears and remains selectable after filtering an empty result page', async () => {
    const page = await setup();
    await page.goto(`http://localhost:3030/workspace/zalo?conversation=${a}`);
    await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Bộ lọc/ }).click();
    for (const tag of tags) await page.getByRole('checkbox', { name: tag.name, exact: true }).waitFor();
    const mci = page.getByRole('checkbox', { name: 'MCI', exact: true });
    const gv = page.getByRole('checkbox', { name: 'GV', exact: true });
    await Promise.all([page.waitForResponse(response => new URL(response.url()).searchParams.has('tagIds')), mci.check()]);
    await gv.waitFor();
    assert.equal(await mci.isChecked(), true);
    assert.equal(await gv.isVisible(), true);
    assert.equal(tagFiltered, true);
    await page.close();
  });
  await test('direct link outside the first page keeps and loads the requested conversation', async () => {
    const page = await setup();
    await page.goto(`http://localhost:3030/workspace/zalo?conversation=${b}`);
    await page.getByRole('button', { name: 'Mở thông tin Fixture B', exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('conversation'), b);
    await page.close();
  });
  await test('Facebook notifications change the open chat without waiting for a read receipt', async () => {
    const page = await setup('facebook');
    await page.goto(`http://localhost:3030/workspace/facebook/inbox?conversation=${a}`);
    await page.getByRole('heading', { name: 'Fixture A', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Thông báo/ }).click();
    await page.getByRole('button', { name: /Open Fixture B/ }).click();
    await page.getByRole('heading', { name: 'Fixture B', exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('conversation'), b);
    await page.close();
  });
  await test('a direct notification link opens the mobile chat pane', async () => {
    const page = await setup();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`http://localhost:3030/workspace/zalo?conversation=${b}`);
    await page.getByRole('button', { name: 'Mở thông tin Fixture B', exact: true }).waitFor();
    await page.close();
  });
  await test('notification exits another member inbox and opens the personal target', async () => {
    const page = await setup('zalo', { organization: true });
    await page.goto(`http://localhost:3030/workspace/zalo?conversation=${a}`);
    await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Bộ lọc/ }).click();
    await page.getByRole('checkbox', { name: 'MCI', exact: true }).check();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Của tôi', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Other member', exact: true }).check();
    await page.getByText('Member thread', { exact: true }).first().waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Bộ lọc/ }).click();
    await page.getByRole('checkbox', { name: 'Member only', exact: true }).waitFor();
    assert.equal(await page.getByRole('checkbox', { name: 'MCI', exact: true }).count(), 0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Thông báo/ }).click();
    await page.getByRole('button', { name: /Open Fixture B/ }).click();
    await page.getByRole('button', { name: 'Mở thông tin Fixture B', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Của tôi', exact: true }).waitFor();
    await page.close();
  });
  await test('an unavailable target reports the error without falling back to another conversation', async () => {
    const page = await setup('zalo', { missingTarget: true });
    await page.goto(`http://localhost:3030/workspace/zalo?conversation=${a}`);
    await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Thông báo/ }).click();
    await page.getByRole('button', { name: /Open Fixture B/ }).click();
    await page.getByText('Fixture target is unavailable', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).count(), 0);
    assert.equal(new URL(page.url()).searchParams.get('conversation'), b);
    await page.goBack();
    await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).waitFor();
    assert.equal(await page.getByText('Fixture target is unavailable', { exact: true }).count(), 0);
    await page.close();
  });
  await test('notification clicked during initial list loading wins over the default selection', async () => {
    const page = await setup('zalo', { slowList: true });
    await page.goto('http://localhost:3030/workspace/zalo');
    await page.getByRole('button', { name: /^Thông báo/ }).click();
    await page.getByRole('button', { name: /Open Fixture B/ }).click();
    await page.getByRole('button', { name: 'Mở thông tin Fixture B', exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('conversation'), b);
    await page.close();
  });
  await test('Facebook notification clears text and staged attachments from the previous chat', async () => {
    const page = await setup('facebook');
    await page.goto(`http://localhost:3030/workspace/facebook/inbox?conversation=${a}`);
    await page.getByRole('heading', { name: 'Fixture A', exact: true }).waitFor();
    const composer = page.locator('textarea');
    await composer.fill('Do not send this draft to another conversation');
    await page.locator('input[type="file"]').first().setInputFiles({ name: 'previous-chat.txt', mimeType: 'text/plain', buffer: Buffer.from('fixture') });
    await page.getByText('previous-chat.txt', { exact: true }).waitFor();
    await page.getByRole('button', { name: /^Thông báo/ }).click();
    await page.getByRole('button', { name: /Open Fixture B/ }).click();
    await page.getByRole('heading', { name: 'Fixture B', exact: true }).waitFor();
    assert.equal(await composer.inputValue(), '');
    assert.equal(await page.getByText('previous-chat.txt', { exact: true }).count(), 0);
    await page.close();
  });
  await test('deleting an active tag also removes its filter condition', async () => {
    const page = await setup();
    await page.goto(`http://localhost:3030/workspace/zalo?conversation=${a}`);
    await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Bộ lọc/ }).click();
    await page.getByRole('checkbox', { name: 'MCI', exact: true }).check();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).waitFor();
    page.on('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Xoá tag MCI', exact: true }).click();
    await page.getByRole('button', { name: /^Bộ lọc/ }).click();
    await page.getByRole('checkbox', { name: 'GV', exact: true }).waitFor();
    await page.getByRole('checkbox', { name: 'MCI', exact: true }).waitFor({ state: 'detached' });
    assert.equal(await page.getByRole('button', { name: 'Bộ lọc', exact: true }).count(), 1);
    await page.close();
  });
  await test('tag catalogue errors are visible and do not prevent opening the chat', async () => {
    const page = await setup('zalo', { failedTags: true });
    await page.goto(`http://localhost:3030/workspace/zalo?conversation=${a}`);
    await page.getByRole('button', { name: 'Mở thông tin Fixture A', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Bộ lọc/ }).click();
    await page.getByRole('alert').getByText('Fixture tags unavailable', { exact: true }).waitFor();
    await page.close();
  });
  for (const status of [403, 404]) {
    await test(`omnichannel explains an unavailable Zalo notification target (HTTP ${status})`, async () => {
      const link = `/omnichannel?source=ZALO&conversation=${b}`;
      const page = await setup('zalo', { organization: true, link, missingTarget: true, status });
      try {
        await page.goto('http://localhost:3030/omnichannel');
        await page.getByRole('button', { name: /^Thông báo/ }).first().click();
        await page.getByText('Open Fixture B', { exact: true }).first().click();
        await page.getByRole('alert').filter({ hasText: 'Hội thoại không còn tồn tại hoặc bạn không có quyền xem' }).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('conversation'), b);
        assert.equal(await page.getByText('Fixture B', { exact: true }).count(), 0);
      } finally {
        await page.close();
      }
    });
  }
} finally { await browser.close(); }
