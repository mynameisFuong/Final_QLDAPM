import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const base = "../src/app/workspace/zalo/bulk-messaging/";

async function load(file, transform = (code) => code) {
  const source = await readFile(new URL(base + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(transform(outputText)).toString("base64")}`);
}

const events = await load("campaign-events.ts");
const headers = await load("excel-header.ts");
const history = await load("bulk-history-model.ts");
const reasons = await load("bulk-reasons.ts");
globalThis.__xlsx = require("xlsx");

const recipient = (overrides = {}) => ({
  id: "r1",
  rowNumber: 2,
  phone: "0900000001",
  displayName: null,
  status: "PENDING",
  errorCode: null,
  providerCode: null,
  errorDetail: null,
  lookupAttempts: 0,
  totalMessages: 3,
  sentMessages: 0,
  ...overrides,
});
const message = (overrides = {}) => ({
  id: "m1",
  position: 0,
  sourceColumn: 1,
  content: "Xin chào",
  status: "PENDING",
  providerMessageId: null,
  errorCode: null,
  errorDetail: null,
  ...overrides,
});
const event = (type, data) => ({ type, data });

test("a lookup or send event moves a waiting customer to processing instantly", () => {
  for (const type of ["LOOKUP_STARTED", "MESSAGE_SENDING"]) {
    const next = events.patchRecipients([recipient()], event(type, { recipientId: "r1" }), new Set());
    assert.equal(next[0].status, "PROCESSING");
  }
  assert.equal(
    events.patchRecipients([recipient({ status: "SUCCESS" })], event("MESSAGE_SENDING", { recipientId: "r1" }), new Set()),
    null,
  );
});

test("a sent message is counted exactly once even when the event is replayed", () => {
  const counted = new Set();
  const sent = event("MESSAGE_SENT", { recipientId: "r1", messageId: "m1" });
  const first = events.patchRecipients([recipient()], sent, counted);
  assert.equal(first[0].sentMessages, 1);
  assert.equal(events.patchRecipients(first, sent, counted), null);
  const second = events.patchRecipients(first, event("MESSAGE_SENT", { recipientId: "r1", messageId: "m2" }), counted);
  assert.equal(second[0].sentMessages, 2);
});

test("recipient results carry the final status and error code", () => {
  const next = events.patchRecipients(
    [recipient()],
    event("RECIPIENT_RESULT", { recipientId: "r1", status: "NOT_FOUND", errorCode: "ZALO_USER_NOT_FOUND", providerCode: "216" }),
    new Set(),
  );
  assert.deepEqual(
    [next[0].status, next[0].errorCode, next[0].providerCode],
    ["NOT_FOUND", "ZALO_USER_NOT_FOUND", "216"],
  );
});

test("events for customers outside the loaded page or without ids are ignored", () => {
  const rows = [recipient()];
  assert.equal(events.patchRecipients(rows, event("RECIPIENT_RESULT", { recipientId: "other", status: "SUCCESS" }), new Set()), null);
  assert.equal(events.patchRecipients(rows, event("RECIPIENT_RESULT", { status: "SUCCESS" }), new Set()), null);
});

test("message states move pending, sending, sent and keep failures distinct", () => {
  let rows = [message(), message({ id: "m2", position: 1, sourceColumn: 2 })];
  rows = events.patchMessages(rows, "r1", event("MESSAGE_SENDING", { messageId: "m1" }));
  assert.equal(rows[0].status, "SENDING");
  rows = events.patchMessages(rows, "r1", event("MESSAGE_SENT", { messageId: "m1", providerMessageId: "zalo-1", warning: null }));
  assert.deepEqual([rows[0].status, rows[0].providerMessageId], ["SENT", "zalo-1"]);
  rows = events.patchMessages(rows, "r1", event("MESSAGE_RESULT", { messageId: "m2", status: "UNKNOWN", errorCode: "SEND_OUTCOME_UNKNOWN" }));
  assert.deepEqual([rows[1].status, rows[1].errorCode], ["UNKNOWN", "SEND_OUTCOME_UNKNOWN"]);
  rows = events.patchMessages(rows, "r1", event("MESSAGE_RESULT", { messageId: "m2", status: "REJECTED", errorCode: "RECIPIENT_CANNOT_MESSAGE" }));
  assert.equal(rows[1].status, "REJECTED");
});

test("a failed customer skips only the messages still waiting", () => {
  const rows = [message({ status: "SENT" }), message({ id: "m2" }), message({ id: "m3" })];
  const next = events.patchMessages(rows, "r1", event("RECIPIENT_RESULT", { recipientId: "r1", status: "UNKNOWN_ERROR" }));
  assert.deepEqual(next.map((row) => row.status), ["SENT", "SKIPPED", "SKIPPED"]);
  assert.equal(events.patchMessages(rows, "r1", event("RECIPIENT_RESULT", { recipientId: "r1", status: "SUCCESS" })), null);
  assert.equal(events.patchMessages(rows, "r1", event("RECIPIENT_RESULT", { recipientId: "other", status: "UNKNOWN_ERROR" })), null);
});

test("live activity names what the worker is doing and clears when it finishes", () => {
  assert.deepEqual(events.activityOf(event("MESSAGE_SENDING", { rowNumber: 7, sourceColumn: 2 })), { kind: "SEND", rowNumber: 7, sourceColumn: 2, image: false });
  assert.deepEqual(events.activityOf(event("LOOKUP_STARTED", { rowNumber: 8 })), { kind: "LOOKUP", rowNumber: 8, attempt: undefined });
  for (const type of ["MESSAGE_SENT", "RECIPIENT_RESULT", "PAUSED", "CANCELLED", "COMPLETED"]) assert.equal(events.activityOf(event(type, {})), null);
  assert.equal(events.activityOf(event("BACKOFF", {})), undefined);
});

test("event cursors compare as big integers and ignore malformed ids", () => {
  assert.equal(events.normalizeEventId("000123"), "123");
  assert.equal(events.normalizeEventId("abc"), null);
  assert.equal(events.normalizeEventId(undefined), null);
  assert.equal(events.compareEventIds("9", "10"), -1);
  assert.equal(events.compareEventIds("9007199254740993", "9007199254740992"), 1);
  assert.equal(events.compareEventIds("5", "5"), 0);
});

test("only terminal and result events trigger a reconcile fetch", () => {
  assert.equal(events.isTerminalEvent(event("CANCELLED", {})), true);
  assert.equal(events.isTerminalEvent(event("MESSAGE_SENT", {})), false);
  assert.equal(events.needsReconcile(event("MESSAGE_SENT", {})), true);
  assert.equal(events.needsReconcile(event("MESSAGE_SENDING", {})), false);
  assert.equal(events.needsReconcile(event("LOOKUP_STARTED", {})), false);
});

test("row comparison skips renders when a refetch brings nothing new", () => {
  assert.equal(events.sameRecipients([recipient()], [recipient()]), true);
  assert.equal(events.sameRecipients([recipient()], [recipient({ sentMessages: 1 })]), false);
  assert.equal(events.sameMessages([message()], [message()]), true);
  assert.equal(events.sameMessages([message()], [message({ status: "SENT" })]), false);
});

test("Excel headers accept Tin nhắn 1..N in any accent or spacing and ignore unrelated columns", () => {
  const report = headers.classifyHeaders(["SĐT", "Họ tên", "Tin nhắn 3", "tin nhan 1", " TIN NHẮN 2 ", "Ghi chú", null]);
  assert.deepEqual(report.messageColumns, [1, 2, 3]);
  assert.equal(report.phoneColumns, 1);
  assert.equal(headers.describeHeaderProblem(report), null);
});

test("Excel header problems are reported before upload", () => {
  assert.match(headers.describeHeaderProblem(headers.classifyHeaders(["Tin nhắn 1"])), /SĐT/);
  assert.match(headers.describeHeaderProblem(headers.classifyHeaders(["SĐT", "SDT", "Tin nhắn 1"])), /nhiều cột SĐT/);
  assert.match(headers.describeHeaderProblem(headers.classifyHeaders(["SĐT", "Tin nhắn 1", "Tin nhan 1"])), /Tin nhắn 1/);
  assert.match(headers.describeHeaderProblem(headers.classifyHeaders(["SĐT", "Ghi chú"])), /Tin nhắn 1/);
  assert.match(headers.describeHeaderProblem(headers.classifyHeaders(["SĐT", "Tin nhắn 1"], 2)), /một worksheet/);
});

const item = (id, status, overrides = {}) => ({
  id,
  accountId: "a",
  name: id,
  status,
  total: 1,
  pauseReason: null,
  createdAt: "2026-10-21T00:00:00.000Z",
  completedAt: null,
  ...overrides,
});

test("history merge keeps older pages while refreshing the newest page in place", () => {
  const current = [item("c", "RUNNING"), item("b", "COMPLETED"), item("a", "CANCELLED")];
  const refreshed = history.mergeItems(current, [item("d", "DRAFT"), item("c", "PAUSED")], 1);
  assert.deepEqual(
    refreshed.map((entry) => [entry.id, entry.status]),
    [["d", "DRAFT"], ["c", "PAUSED"], ["b", "COMPLETED"], ["a", "CANCELLED"]],
  );
  const more = history.mergeItems(refreshed, [item("z", "COMPLETED"), item("a", "CANCELLED")], 2);
  assert.deepEqual(more.map((entry) => entry.id), ["d", "c", "b", "z", "a"]);
});

test("history filters separate cancelled, completed and still-active campaigns", () => {
  const all = [item("1", "CANCELLED"), item("2", "COMPLETED"), item("3", "RUNNING"), item("4", "CANCELLING"), item("5", "DRAFT"), item("6", "PAUSED"), item("7", "SCHEDULED")];
  const ids = (filter) => all.filter((entry) => history.matchesFilter(entry, filter)).map((entry) => entry.id);
  assert.deepEqual(ids("CANCELLED"), ["1"]);
  assert.deepEqual(ids("COMPLETED"), ["2"]);
  assert.deepEqual(ids("active"), ["3", "4", "5", "6", "7"]);
  assert.equal(ids("all").length, 7);
});

test("every final lookup failure keeps its own status, reason and Zalo detail", () => {
  const cases = [
    ["NOT_FOUND", "ZALO_USER_NOT_FOUND", "216", null],
    ["SEARCH_RESTRICTED", "ZALO_SEARCH_RESTRICTED", "212", "Người dùng không cho phép tìm kiếm"],
    ["CANNOT_MESSAGE", "RECIPIENT_CANNOT_MESSAGE", "123", null],
    ["CONNECTION_ERROR", "LOOKUP_CONNECTION_ERROR", "ECONNRESET", "socket hang up"],
    ["UNKNOWN_ERROR", "PROVIDER_UNKNOWN_ERROR", null, "Lỗi không rõ"],
  ];
  for (const [status, errorCode, providerCode, errorDetail] of cases) {
    const stuck = recipient({ status: "PROCESSING", lookupAttempts: 2, errorCode: "LOOKUP_TIMEOUT" });
    const next = events.patchRecipients([stuck], event("RECIPIENT_RESULT", { recipientId: "r1", status, errorCode, providerCode, errorDetail }), new Set());
    assert.deepEqual([next[0].status, next[0].errorCode, next[0].providerCode, next[0].errorDetail], [status, errorCode, providerCode, errorDetail]);
  }
});

test("a lookup retry keeps the customer in progress and records the attempt", () => {
  const next = events.patchRecipients(
    [recipient({ status: "PROCESSING" })],
    event("LOOKUP_RETRY", { recipientId: "r1", rowNumber: 2, attempt: 1, maxAttempts: 3, errorCode: "LOOKUP_TIMEOUT", providerCode: null, errorDetail: null, retryAt: "2026-10-22T10:00:07.000Z" }),
    new Set(),
  );
  assert.deepEqual([next[0].status, next[0].errorCode, next[0].lookupAttempts], ["PROCESSING", "LOOKUP_TIMEOUT", 1]);
  const resolved = events.patchRecipients(next, event("RECIPIENT_RESOLVED", { recipientId: "r1" }), new Set());
  assert.deepEqual([resolved[0].errorCode, resolved[0].errorDetail], [null, null]);
});

test("retry and backoff become visible activity with their countdown targets", () => {
  assert.deepEqual(
    events.activityOf(event("LOOKUP_RETRY", { rowNumber: 5, attempt: 1, maxAttempts: 3, retryAt: "2026-10-22T10:00:07.000Z" })),
    { kind: "RETRY", rowNumber: 5, attempt: 1, maxAttempts: 3, retryAt: "2026-10-22T10:00:07.000Z" },
  );
  assert.deepEqual(
    events.activityOf(event("BACKOFF", { code: "PROVIDER_RATE_LIMITED", level: 1, retryAt: "2026-10-22T10:00:30.000Z" })),
    { kind: "BACKOFF", retryAt: "2026-10-22T10:00:30.000Z", code: "PROVIDER_RATE_LIMITED" },
  );
  assert.deepEqual(events.activityOf(event("LOOKUP_STARTED", { rowNumber: 5, attempt: 2 })), { kind: "LOOKUP", rowNumber: 5, attempt: 2 });
});

test("message failures carry the Zalo detail and a sent message clears it", () => {
  let rows = [message()];
  rows = events.patchMessages(rows, "r1", event("MESSAGE_RESULT", { messageId: "m1", status: "REJECTED", errorCode: "RECIPIENT_CANNOT_MESSAGE", errorDetail: "Không nhận tin người lạ" }));
  assert.deepEqual([rows[0].status, rows[0].errorDetail], ["REJECTED", "Không nhận tin người lạ"]);
  rows = events.patchMessages(rows, "r1", event("MESSAGE_SENT", { messageId: "m1", providerMessageId: "z1", warning: null }));
  assert.deepEqual([rows[0].status, rows[0].errorDetail], ["SENT", null]);
});

test("detail changes are not hidden by the row comparison", () => {
  assert.equal(events.sameRecipients([recipient()], [recipient({ errorDetail: "x" })]), false);
  assert.equal(events.sameRecipients([recipient()], [recipient({ lookupAttempts: 1 })]), false);
  assert.equal(events.sameMessages([message()], [message({ errorDetail: "x" })]), false);
});

test("every failure code the backend can store has a Vietnamese reason", () => {
  const codes = [
    "ZALO_USER_NOT_FOUND", "ZALO_SEARCH_RESTRICTED", "RECIPIENT_CANNOT_MESSAGE", "RECIPIENT_ACCOUNT_BLOCKED", "LOOKUP_CONNECTION_ERROR", "LOOKUP_TIMEOUT",
    "PROVIDER_UNKNOWN_ERROR", "PROVIDER_RATE_LIMITED", "PROVIDER_PROTECTION", "PROVIDER_AUTH_OR_RESTRICTION", "STRANGER_MESSAGE_BLOCKED",
    "LOOKUP_HOURLY_LIMIT", "LOOKUP_DAILY_LIMIT", "SOFT_LOOKUP_HOURLY_LIMIT", "SOFT_LOOKUP_DAILY_LIMIT", "BATCH_COOLDOWN",
    "ACCOUNT_OFFLINE", "ACCOUNT_STATUS_TIMEOUT", "SEND_OUTCOME_UNKNOWN", "PROVIDER_TIMEOUT", "LOCAL_RATE_LIMIT", "LOCAL_LOOKUP_RATE_LIMIT",
    "THREAD_TYPE_CONFLICT", "DUPLICATE_ZALO_USER", "NO_MESSAGE_CONTENT", "CAMPAIGN_CANCELLED", "PREVIOUS_STEP_NOT_CONFIRMED",
    "ADMIN_PAUSED", "SCHEDULE_PAUSED", "INBOX_PERSISTENCE_FAILED", "INTERNAL_WORKER_ERROR", "CONNECTOR_UNAVAILABLE",
  ];
  for (const code of codes) assert.notEqual(reasons.reasonLabel(code), code, code);
  assert.equal(reasons.reasonLabel("SOMETHING_NEW"), "SOMETHING_NEW");
  assert.equal(reasons.reasonLabel(null), "");
  assert.match(reasons.reasonLabel("ZALO_SEARCH_RESTRICTED"), /tìm kiếm/);
  assert.match(reasons.reasonLabel("RECIPIENT_CANNOT_MESSAGE"), /người lạ/);
});

test("self-send, unverified and duplicate outcomes become final results with their detail", () => {
  const cases = [
    ["SELF_SEND", "SELF_SEND", null, "Zalo ID của số điện thoại trùng với tài khoản đang gửi."],
    ["UNVERIFIED", "PROVIDER_UNKNOWN_ERROR", null, "Không rõ"],
    ["SKIPPED", "DUPLICATE_ZALO_USER", null, null],
  ];
  for (const [status, errorCode, providerCode, errorDetail] of cases) {
    const next = events.patchRecipients([recipient({ status: "PROCESSING" })], event("RECIPIENT_RESULT", { recipientId: "r1", status, errorCode, providerCode, errorDetail }), new Set());
    assert.deepEqual([next[0].status, next[0].errorCode, next[0].errorDetail], [status, errorCode, errorDetail]);
  }
});

test("a customer failure skips the customer's remaining messages in the open preview", () => {
  const rows = [message({ status: "SENT" }), message({ id: "m2" }), message({ id: "m3" })];
  for (const status of ["SELF_SEND", "UNVERIFIED", "NOT_FOUND", "SKIPPED"]) {
    const next = events.patchMessages(rows, "r1", event("RECIPIENT_RESULT", { recipientId: "r1", status }));
    assert.deepEqual(next.map((row) => row.status), ["SENT", "SKIPPED", "SKIPPED"], status);
  }
});

test("only campaign-wide reasons are allowed to raise a paused-campaign warning", () => {
  for (const code of ["ADMIN_PAUSED", "SCHEDULE_PAUSED", "PROVIDER_RATE_LIMITED", "PROVIDER_PROTECTION", "STRANGER_MESSAGE_BLOCKED", "LOOKUP_HOURLY_LIMIT", "LOOKUP_DAILY_LIMIT", "SOFT_LOOKUP_HOURLY_LIMIT", "SOFT_LOOKUP_DAILY_LIMIT", "BATCH_COOLDOWN", "INBOX_PERSISTENCE_FAILED", "ACCOUNT_OFFLINE", "REPEATED_PROVIDER_ERRORS", "INTERNAL_WORKER_ERROR", "LOCAL_RATE_LIMIT"])
    assert.equal(reasons.isCampaignWideReason(code), true, code);
  for (const code of ["ZALO_USER_NOT_FOUND", "ZALO_SEARCH_RESTRICTED", "RECIPIENT_CANNOT_MESSAGE", "RECIPIENT_ACCOUNT_BLOCKED", "SELF_SEND", "PROVIDER_UNKNOWN_ERROR", "LOOKUP_CONNECTION_ERROR", "LOOKUP_TIMEOUT", "DUPLICATE_ZALO_USER", "INVALID_PROVIDER_USER_ID", null, undefined, ""])
    assert.equal(reasons.isCampaignWideReason(code), false, String(code));
});

test("failed customers are told apart from waiting, running and successful ones", () => {
  for (const status of ["NOT_FOUND", "SEARCH_RESTRICTED", "CANNOT_MESSAGE", "SELF_SEND", "UNVERIFIED", "CONNECTION_ERROR", "UNKNOWN_ERROR"])
    assert.equal(reasons.isFailedStatus(status), true, status);
  for (const status of ["SUCCESS", "PENDING", "PROCESSING", "SKIPPED", "CANCELLED"])
    assert.equal(reasons.isFailedStatus(status), false, status);
  assert.match(reasons.reasonLabel("SELF_SEND"), /chính nick đang gửi/);
  assert.match(reasons.reasonLabel("REPEATED_PROVIDER_ERRORS"), /liên tiếp/);
  assert.match(
    reasons.reasonLabel("PROVIDER_UNKNOWN_ERROR", "UNVERIFIED"),
    /số điện thoại/,
  );
  assert.match(
    reasons.reasonLabel("PROVIDER_UNKNOWN_ERROR", "UNKNOWN_ERROR"),
    /gửi tin nhắn/,
  );
  assert.notEqual(
    reasons.reasonLabel("PROVIDER_UNKNOWN_ERROR"),
    "PROVIDER_UNKNOWN_ERROR",
  );
});
