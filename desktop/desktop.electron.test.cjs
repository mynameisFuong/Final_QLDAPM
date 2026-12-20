'use strict';

// Run with: npx electron desktop.electron.test.cjs
const { app, BrowserWindow, Menu } = require('electron');
const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { readSettings } = require('./settings-store.cjs');

const profile = mkdtempSync(path.join(tmpdir(), 'martech-desktop-test-'));
app.setPath('userData', profile);
const savedUrl = () => readSettings(path.join(profile, 'desktop-settings.json')).appUrl;

async function until(check, description) {
  const deadline = Date.now() + 8000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out: ' + description);
    await delay(40);
  }
}

async function serve(statusFor) {
  const server = createServer((req, res) => {
    res.writeHead(statusFor(req.url), { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<title>Desktop test</title>');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject).listen(0, '127.0.0.1', resolve);
  });
  return 'http://127.0.0.1:' + server.address().port;
}

async function run() {
  let defaultStatus = 200;
  let requests = 0;
  const home = await serve(() => defaultStatus);
  const custom = await serve((url) => {
    if (url === '/missing') return 404;
    if (url === '/change' && ++requests === 2) return 500;
    return 200;
  });
  process.env.MARTECH_DESKTOP_APP_URL = home;
  require('./main.cjs');
  await app.whenReady();
  await until(() => BrowserWindow.getAllWindows()[0]?.webContents.getURL() === home + '/', 'launch');
  const [win] = BrowserWindow.getAllWindows();
  const wc = win.webContents;
  const js = (script) => wc.executeJavaScript(script);
  const setup = async () => {
    Menu.getApplicationMenu().items[0].submenu.items.find(item => item.label.includes('máy chủ')).click();
    await until(() => wc.getURL().includes('mode=setup') && !wc.isLoading(), 'setup');
  };
  const submit = (url) => js(`document.querySelector('input').value = ${JSON.stringify(url)};
    document.querySelector('#save-btn').click()`);
  const offline = async (url) => {
    await until(() => wc.getURL().includes('mode=offline') && !wc.isLoading() &&
      js("document.querySelector('#offline-reason').innerText.includes('HTTP 500')"), 'offline');
    assert.equal(await js("document.querySelector('input').value"), url);
  };
  const retry = () => js("document.querySelector('#retry-btn').click()");
  await setup();
  await submit(custom + '/missing');
  await until(() => js("document.querySelector('#form-error').innerText.includes('404')"), '404');
  assert.equal(savedUrl(), null);
  await submit(custom + '/change');
  await offline(custom + '/change');
  assert.equal(savedUrl(), null);
  await retry();
  await until(() => savedUrl() === custom + '/change', 'saved after retry');
  assert.equal(wc.navigationHistory.canGoBack(), false);
  await setup();
  defaultStatus = 500;
  await js("document.querySelector('#reset-btn').click()");
  await offline(home);
  assert.equal(savedUrl(), custom + '/change');
  defaultStatus = 200;
  await retry();
  await until(() => savedUrl() === null && wc.getURL() === home + '/', 'reset after retry');
  assert.equal(wc.navigationHistory.canGoBack(), false);
  const listeners = wc.listeners('page-title-updated');
  assert.ok(listeners.length);
  win.destroy();
  for (const listener of listeners) listener.call(wc, {}, '(1) Late title');
}

run().then(() => {
  console.log('Desktop integration checks passed');
  app.exit(0);
}, (error) => {
  console.error(error);
  app.exit(1);
});
