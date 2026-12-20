// Run with the frontend dev server on localhost:3030. All API calls use shared fixtures.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const accountId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });

async function setup(platform, shared, mobile = false) {
  const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15000);
  await page.addInitScript(() => localStorage.setItem('martech100:access_token', 'fixture-token'));
  const conversation = id => {
    const state = shared.get(id);
    const common = { unreadCount: state.unreadCount, markedUnreadAt: state.markedUnreadAt, pinnedAt: null, messageCount: 0, messages: [] };
    const name = id === a ? 'Fixture A' : 'Fixture B';
    const time = id === a ? '2026-11-16T01:00:00Z' : '2026-11-15T01:00:00Z';
    return platform === 'facebook'
      ? { ...common, id, threadId: id, updatedTime: time, customer: { id, customerId: id, name, tags: [] }, page: { id: 'page-a', name: 'Fixture Page' } }
      : { ...common, conversationId: id, threadId: id, threadType: 'USER', name, avatarUrl: null, lastMessage: 'Fixture message', lastMessageAt: time,
          needsReply: false, account: { accountId, name: 'Fixture nick', avatarUrl: null, status: 'connected' }, tags: [] };
  };
  const rows = () => [a, b].map(conversation).sort((left, right) => (right.markedUnreadAt ?? '').localeCompare(left.markedUnreadAt ?? ''));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const path = url.pathname.replace('/api/v1/', '').replace('/api/', '');
    const json = value => route.fulfill({ json: value });
    if (path === 'users/me') return json({ id: 'fixture-user', username: 'fixture', email: 'fixture@example.test', role: 'admin' });
    if (path.includes('preferences')) return json({ language: 'vi', theme: 'dark' });
    if (path === 'organizations/me') return json([]);
    if (path.startsWith('notifications/')) return json({ count: 0, zalo: 0, facebook: 0 });
    if (path === 'facebook/inbox') return json({ conversations: rows(), pages: [{ id: 'page-a', name: 'Fixture Page' }] });
    if (path === 'zalo/inbox/accounts') return json({ accounts: [{ accountId, connected: true, displayName: 'Fixture nick' }] });
    if (path === 'inbox/zalo/tags') return json([]);
    if (path === 'inbox/zalo/conversations') return json({ conversations: rows(), hasMore: false });
    const action = path.match(/^inbox\/(?:zalo\/)?conversations\/([^/]+)\/(read|unread)$/);
    if (action) {
      const [, id, name] = action;
      const state = { unreadCount: name === 'unread' ? 1 : 0, markedUnreadAt: name === 'unread' ? new Date().toISOString() : null };
      shared.set(id, state);
      return json(state);
    }
    const detail = path.match(/^inbox\/(?:zalo\/)?conversations\/([^/]+)$/);
    if (detail) return json(conversation(detail[1]));
    if (path.endsWith('/stream')) return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': fixture\n\n' });
    if (path.includes('/pins')) return json({ pins: [] });
    return json({});
  });
  return page;
}

try {
  for (const platform of ['facebook', 'zalo']) {
    for (const mobile of [false, true]) {
      await test(`${platform}: shared unread moves to top, persists after reload, and clears on opening (${mobile ? 'mobile' : 'desktop'})`, async () => {
        const shared = new Map([a, b].map(id => [id, { unreadCount: 0, markedUnreadAt: null }]));
        const page = await setup(platform, shared, mobile);
        const url = `http://localhost:3030/workspace/${platform === 'facebook' ? 'facebook/inbox' : 'zalo'}`;
        const row = id => page.locator(platform === 'facebook' ? `li:has(button[data-conversation-id="${id}"])` : `div[data-conversation-id="${id}"]`);
        const order = () => page.locator(platform === 'facebook' ? 'button[data-conversation-id]' : 'div[data-conversation-id]').evaluateAll(nodes => nodes.map(node => node.dataset.conversationId));
        await page.goto(url);
        await row(b).getByRole('button', { name: 'Đánh dấu chưa đọc', exact: true }).waitFor();
        assert.deepEqual(await order(), [a, b]);
        await row(b).getByRole('button', { name: 'Đánh dấu chưa đọc', exact: true }).click();
        await row(b).getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).waitFor();
        assert.deepEqual(await order(), [b, a]);
        assert.equal(new URL(page.url()).searchParams.get('conversation'), null);
        await page.screenshot({ path: `/tmp/inbox-${platform}-${mobile ? 'mobile' : 'desktop'}.png` });

        // A separate client sees the same server-side mark.
        const teammate = await setup(platform, shared, mobile);
        await teammate.goto(url);
        const teammateRow = teammate.locator(platform === 'facebook' ? `li:has(button[data-conversation-id="${b}"])` : `div[data-conversation-id="${b}"]`);
        await teammateRow.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).waitFor();
        await teammate.close();
        await page.reload();
        await row(b).getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).waitFor();
        assert.deepEqual(await order(), [b, a]);
        const open = platform === 'facebook' ? row(b).locator('button[data-conversation-id]') : row(b).locator('button').first();
        await Promise.all([
          page.waitForResponse(response => /\/conversations\/[^/]+\/read$/.test(new URL(response.url()).pathname)),
          open.click(),
        ]);
        assert.equal(shared.get(b).unreadCount, 0);
        if (!mobile) {
          await row(b).getByRole('button', { name: 'Đánh dấu chưa đọc', exact: true }).waitFor();
          assert.deepEqual(await order(), [a, b]);
          // Marking the currently open thread returns to the list and does not auto-read it.
          await row(b).getByRole('button', { name: 'Đánh dấu chưa đọc', exact: true }).click();
          await page.waitForURL(value => !value.searchParams.has('conversation'));
          await row(b).getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).waitFor();
          assert.equal(shared.get(b).unreadCount, 1);
          // Explicit read is also available without opening the chat.
          await row(b).getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
          await row(b).getByRole('button', { name: 'Đánh dấu chưa đọc', exact: true }).waitFor();
          assert.equal(new URL(page.url()).searchParams.get('conversation'), null);
          assert.deepEqual(await order(), [a, b]);
        }
        assert.equal(await page.locator('body').evaluate(node => node.scrollWidth > window.innerWidth), false);
        await page.close();
      });
    }
  }
} finally {
  await browser.close();
}
