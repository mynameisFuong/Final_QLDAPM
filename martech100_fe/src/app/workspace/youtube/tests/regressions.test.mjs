import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
function load(file, apiFetch) {
  const code = ts.transpileModule(
    readFileSync(new URL(file, import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText;
  const result = { exports: {} };
  vm.runInNewContext(code, {
    module: result,
    exports: result.exports,
    require: () => ({ apiFetch }),
  });
  return result.exports;
}
const channels = Array.from({ length: 51 }, (_, i) => ({
  id: `ch-${i}`,
  title: `Channel ${i}`,
  managementStatus: "CONNECTED",
}));
test("channel picker includes the second page and forwards its abort signal", async () => {
  const calls = [],
    controller = new AbortController();
  const directory = load("../channel-directory.ts", async (url, options) => {
    calls.push(url);
    assert.equal(options.signal, controller.signal);
    return url.endsWith("page=1")
      ? { channels: channels.slice(0, 50), hasMore: true }
      : { channels: channels.slice(50), hasMore: false };
  });
  const result = await directory.loadYouTubeChannelDirectory(controller.signal);
  assert.equal(result.length, 51);
  assert.equal(result.at(-1).id, "ch-50");
  assert.equal(calls.length, 2);
});
test("upload targets include OAuth connections after page one", async () => {
  const directory = load("../channel-directory.ts", async (url) =>
    url.endsWith("page=1")
      ? { connections: channels.slice(0, 20), hasMore: true }
      : { connections: channels.slice(20, 21), hasMore: false },
  );
  assert.equal((await directory.loadYouTubeConnectionDirectory()).length, 21);
});
test("aborted and malformed directory loads stop before requesting more pages", async () => {
  const controller = new AbortController();
  let calls = 0;
  const directory = load("../channel-directory.ts", async () => {
    calls++;
    controller.abort();
    return { channels, hasMore: true };
  });
  await assert.rejects(
    directory.loadYouTubeChannelDirectory(controller.signal),
  );
  assert.equal(calls, 1);
  const malformed = load("../channel-directory.ts", async () => ({
    channels: [],
    hasMore: true,
  }));
  await assert.rejects(malformed.loadYouTubeChannelDirectory(), /pagination/);
});
test("selected-channel sync reports both HTTP failures", async () => {
  const sync = load("../report-sync.ts", async () => {
    throw new Error("provider unavailable");
  });
  const failures = await sync.syncYouTubeReport("ch-0", channels);
  assert.equal(failures.length, 2);
  assert.equal(failures[0].stage, "videos");
  assert.equal(failures[1].stage, "analytics");
});
test("Analytics status inside HTTP 200 is checked before declaring success", async () => {
  const sync = load("../report-sync.ts", async (url) =>
    url.includes("/analytics/")
      ? { status: "api_not_enabled_or_denied" }
      : { synced: 2 },
  );
  const failures = await sync.syncYouTubeReport("ch-0", channels);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].stage, "analytics");
});
test("sync-all preserves video failures and inspects every OAuth channel", async () => {
  const calls = [];
  const sync = load("../report-sync.ts", async (url) => {
    calls.push(url);
    return url === "youtube/sync"
      ? { failed: [{ title: "Failed video channel" }] }
      : { status: "ready" };
  });
  const failures = await sync.syncYouTubeReport("all", channels);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].channel, "Failed video channel");
  assert.equal(calls.length, 52);
});
test("public-only channel sync does not request unavailable OAuth Analytics", async () => {
  const calls = [];
  const sync = load("../report-sync.ts", async (url) => {
    calls.push(url);
    return { synced: 1 };
  });
  assert.equal(
    (
      await sync.syncYouTubeReport("public", [
        { id: "public", title: "Public", managementStatus: "PUBLIC_ONLY" },
      ])
    ).length,
    0,
  );
  assert.equal(calls.length, 1);
});
