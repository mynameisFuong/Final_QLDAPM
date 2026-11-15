import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/app/workspace/tiktok/reports/report-chart-data.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { summarizeChannels } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

function content(accountId, channel, interactions) {
  return { platform: "TikTok", accountId, channel, interactions };
}

test("distribution includes connected accounts without matching videos and accounts with zero interactions", () => {
  const accounts = [
    { openId: "a", displayName: "ChatGPT Gemini Claude" },
    { openId: "b", displayName: "fuong08052005" },
    { openId: "c", displayName: "nphuonggg" },
  ];
  const channels = summarizeChannels([
    content("a", accounts[0].displayName, 35),
    content("b", accounts[1].displayName, 0),
  ], accounts);
  assert.deepEqual(channels.map(({ name, value, contentCount }) => ({ name, value, contentCount })), [
    { name: "ChatGPT Gemini Claude", value: 35, contentCount: 1 },
    { name: "fuong08052005", value: 0, contentCount: 1 },
    { name: "nphuonggg", value: 0, contentCount: 0 },
  ]);
});

test("distribution uses platform and account ID, not display name, and respects supplied account selection", () => {
  const channels = summarizeChannels([
    content("a", "Cùng tên", 3),
    content("b", "Cùng tên", 5),
    { platform: "Facebook", accountId: "a", channel: "Cùng tên", interactions: 7 },
  ], [{ openId: "a", displayName: "Cùng tên" }, { openId: "b", displayName: "Cùng tên" }]);
  assert.deepEqual(channels.map(({ id, value }) => ({ id, value })), [
    { id: "Facebook:a", value: 7 }, { id: "TikTok:b", value: 5 }, { id: "TikTok:a", value: 3 },
  ]);
  assert.deepEqual(summarizeChannels([], [{ openId: "b", displayName: "Cùng tên" }]).map(({ id }) => id), ["TikTok:b"]);
});
