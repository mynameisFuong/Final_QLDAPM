// Run against a local production build with UAT_PORT=3139 node --test tests/omnichannel-notification.browser.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:' + Number(process.env.UAT_PORT || 3030);
const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('a malformed notification never guesses the channel or loads the target', async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage();
    const targets = [];
    await page.addInitScript(() => localStorage.setItem('martech100:access_token', 'fixture-token'));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const path = url.pathname.replace(/^\/api\/(v1\/)?/, '');
      if (path.includes(id)) targets.push(path);
      const fixtures = {
        'users/me': { id: 'fixture', username: 'fixture', role: 'admin' },
        'settings/preferences': { language: 'vi', theme: 'dark' },
        'organizations/me': [],
        'notifications': [],
        'notifications/unread-count': { count: 0 },
        'inbox/unified/conversations': { conversations: [], accounts: [], tags: [], total: 0, totalAll: 0, hasMore: false },
      };
      return route.fulfill({ json: fixtures[path] ?? {} });
    });
    for (const source of ['', '&source=OTHER', '&source=ZALO&source=FACEBOOK']) {
      await page.goto(origin + '/omnichannel?conversation=' + id + source);
      await page.getByRole('alert').filter({ hasText: 'Liên kết hội thoại thiếu' }).waitFor({ timeout: 8000 });
      assert.deepEqual(targets, []);
    }
  } finally {
    await browser.close();
  }
});
