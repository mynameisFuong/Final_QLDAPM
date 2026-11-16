import { chromium } from 'playwright';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
const browser = await chromium.launch();
const context = await browser.newContext({ storageState: path.join(os.tmpdir(), 'martech-ui-audit-session.json') });
await context.route('**/*', route => ['GET','HEAD','OPTIONS'].includes(route.request().method()) ? route.continue() : route.fulfill({status:409,body:'{"error":"Audit mutation blocked"}'}));
const page = await context.newPage();
await page.goto('http://localhost:3030/workspace/zalo');
const data = await page.evaluate(async () => {
  const paths = ['/api/auth/me','/api/zalo/inbox/capabilities','/api/zalo/inbox'];
  const result = {};
  for (const path of paths) { const response = await fetch(path); const body = await response.json(); result[path] = path.endsWith('/inbox') ? { status:response.status, keys:Object.keys(body), count:body.items?.length ?? body.conversations?.length, exampleKeys:Object.keys(body.items?.[0] ?? body.conversations?.[0] ?? {}) } : path.endsWith('/me') ? {status:response.status} : {status:response.status,body}; }
  return result;
});
console.log(JSON.stringify(data));
await fs.mkdir('artifacts/ui-audit/zalo-actions', {recursive:true});
await page.waitForTimeout(2000);
await page.screenshot({path:'artifacts/ui-audit/zalo-actions/before-1440.png'});
await context.unrouteAll({behavior:'ignoreErrors'}); await browser.close();
