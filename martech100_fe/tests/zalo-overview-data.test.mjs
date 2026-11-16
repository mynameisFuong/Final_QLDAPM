import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/app/workspace/zalo/overview/overview-data.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { presetRange, validRange, inRange, waitingConversations, uniqueConversations, completeHistoryTrend } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("date filters use inclusive Vietnamese calendar days and reject invalid ranges", () => {
  assert.deepEqual(presetRange("week", new Date("2026-10-11T18:00:00Z")), { from: "2026-10-06", to: "2026-10-12" });
  assert.deepEqual(presetRange("month", new Date("2026-10-12T10:00:00Z")), { from: "2026-09-13", to: "2026-10-12" });
  assert.equal(validRange({ from: "2026-02-30", to: "2026-03-02" }), false);
  assert.equal(validRange({ from: "2026-10-12", to: "2026-10-11" }), false);
  assert.equal(validRange({ from: "2025-01-01", to: "2026-01-02" }), false);
  const range = { from: "2026-10-12", to: "2026-10-12" };
  assert.equal(inRange("2026-10-11T17:00:00Z", range), true);
  assert.equal(inRange("2026-10-12T16:59:59Z", range), true);
  assert.equal(inRange("2026-10-12T17:00:00Z", range), false);
});

test("waiting conversations depend on explicit backend direction rather than unread counts", () => {
  const rows = [
    { conversationId: "read-but-waiting", threadType: "USER", needsReply: true, unreadCount: 0, lastMessageAt: "2026-10-10T00:00:00Z" },
    { conversationId: "unread-but-replied", threadType: "USER", needsReply: false, unreadCount: 10, lastMessageAt: "2026-10-09T00:00:00Z" },
    { conversationId: "unknown", threadType: "USER", unreadCount: 5, lastMessageAt: "2026-10-09T00:00:00Z" },
    { conversationId: "group", threadType: "GROUP", needsReply: true, lastMessageAt: "2026-10-09T00:00:00Z" },
  ];
  assert.deepEqual(waitingConversations(rows).map((row) => row.conversationId), ["read-but-waiting"]);
  assert.equal(uniqueConversations([rows[0], rows[0]]).length, 1);
});

test("daily totals reject truncated history and deduplicate messages and active conversations", () => {
  const message = { id: "m1", sentAt: "2026-10-11T18:00:00Z", undoneAt: null };
  const row = { conversationId: "c1", account: { accountId: "a1" }, messageCount: 1, messages: [message] };
  const range = { from: "2026-10-11", to: "2026-10-12" };
  assert.equal(completeHistoryTrend([{ ...row, messageCount: 50 }], range), null);
  assert.deepEqual(completeHistoryTrend([row, row], range), [
    { date: "2026-10-11", label: "11/10", conversations: 0, messages: 0 },
    { date: "2026-10-12", label: "12/10", conversations: 1, messages: 1 },
  ]);
  assert.equal(completeHistoryTrend([{ ...row, messages: [{ ...message, sentAt: "invalid" }] }], range), null);
});
