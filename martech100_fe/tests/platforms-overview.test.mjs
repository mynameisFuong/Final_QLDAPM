import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/platforms-overview-client.ts", import.meta.url), "utf8");
function load(apiFetch) {
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, require: (id) => id.endsWith("api-client") ? { apiFetch } : { getToken: () => null },
    AbortSignal, Intl, Date,
  });
  return exports.getPlatformsOverview;
}
const values = {
  "facebook/connected-pages-count": { count: 2 },
  "insights/hub-summary": { totals: { comments: 7 } },
  "insights/pages/posts-summary": { total: 10 },
  "inbox/unified/summary?source=FACEBOOK": { messageCount: 20, customerCount: 3 },
  "integrations/zalo-personal": { connected: true },
  "inbox/unified/summary?source=ZALO": { messageCount: 30, customerCount: 4 },
  "tiktok/hub-summary": { accountCount: 1, videoCount: 12, comments: 5 },
  "youtube/channels": { summary: { connectedChannelTotal: 1, storedVideoTotal: 8 } },
  "notifications?onlyUnread=true&limit=100": [],
};

test("renders fast platforms before a slow integration and preserves final totals", async () => {
  let finishSlow;
  const updates = [];
  const getOverview = load((path) => path === "tiktok/hub-summary"
    ? new Promise((resolve) => { finishSlow = resolve; })
    : Promise.resolve(values[path]));
  const pending = getOverview((data) => updates.push(data));
  await new Promise(setImmediate);
  const partial = updates.at(-1);
  assert.equal(partial.platforms.facebook.stats[1].value, "20");
  assert.equal(partial.platforms.zalo.stats[1].value, "4");
  assert.equal(partial.platforms.youtube.stats[0].value, "8");
  assert.equal(partial.platforms.tiktok, undefined);
  assert.equal(partial.systemOverview[3].value, "—");
  finishSlow(values["tiktok/hub-summary"]);
  const final = await pending;
  assert.equal(final.platforms.tiktok.stats[0].value, "12");
  assert.equal(final.systemOverview[0].value, "4 / 5");
  assert.equal(final.systemOverview[2].value, "50");
  assert.equal(final.systemOverview[3].value, "12");
});

test("a failed summary is unavailable rather than a false disconnected/zero", async () => {
  const result = await load((path) => path === "tiktok/hub-summary"
    ? Promise.reject(new Error("offline")) : Promise.resolve(values[path]))();
  assert.equal(result.platforms.tiktok.status, "unavailable");
  assert.equal(result.platforms.tiktok.stats[0].value, "—");
  assert.equal(result.platforms.facebook.status, "connected");
});

test("leaving the page cancels requests and stops state updates", async () => {
  const controller = new AbortController();
  let updates = 0;
  const pending = load((_path, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }))(() => updates++, controller.signal);
  assert.equal(updates, 1);
  controller.abort();
  await pending;
  assert.equal(updates, 1);
});

test("a request timeout settles the affected card", async () => {
  const original = AbortSignal.timeout;
  const timer = new AbortController();
  AbortSignal.timeout = () => timer.signal;
  try {
    const pending = load((path, { signal }) => path === "tiktok/hub-summary"
      ? new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)))
      : Promise.resolve(values[path]))();
    timer.abort(new Error("timeout"));
    const result = await pending;
    assert.equal(result.platforms.tiktok.status, "unavailable");
    assert.equal(result.platforms.youtube.status, "connected");
  } finally { AbortSignal.timeout = original; }
});
