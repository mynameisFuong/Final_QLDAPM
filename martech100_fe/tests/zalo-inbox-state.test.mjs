import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../src/app/workspace/zalo/zalo-inbox-state.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { assertConfirmedZaloSend, shouldShowNoZaloAccount, isCurrentGroupSender, isMatchingSenderProfile, safeMediaUrl, isConfirmedZaloAction } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

test("media accepts only absolute HTTP(S) URLs", () => {
  assert.equal(safeMediaUrl("https://example.com/photo.jpg"), "https://example.com/photo.jpg");
  for (const value of [null, "", "javascript:alert(1)", "data:image/png;base64,abc", "file:///secret", "/relative", "broken"]) assert.equal(safeMediaUrl(value), null);
});

test("actions require exact backend confirmation, never an uncertain or failed response", () => {
  assert.equal(isConfirmedZaloAction({ sent: true, messageId: "confirmed" }, "reply"), true);
  for (const result of [null, {}, { sent: false }, { sent: true }, { status: "UNCERTAIN" }, { error: "offline" }]) assert.equal(isConfirmedZaloAction(result, "reply"), false);
  assert.equal(isConfirmedZaloAction({ icon: "/-heart" }, "reaction", "/-heart"), true);
  assert.equal(isConfirmedZaloAction({ icon: "" }, "reaction", ""), true);
  for (const result of [null, {}, { icon: "/-strong" }, { error: "failed" }]) assert.equal(isConfirmedZaloAction(result, "reaction", "/-heart"), false);
});

test("member selection cannot survive a change of conversation, account, group or thread type", () => {
  const target = { conversationId: "conversation-a", sourceAccountId: "account-a", groupId: "group-a" };
  const conversation = { conversationId: "conversation-a", threadId: "group-a", threadType: "GROUP", account: { accountId: "account-a" } };
  assert.equal(isCurrentGroupSender(target, conversation), true);
  assert.equal(isCurrentGroupSender(target, { ...conversation, conversationId: "conversation-b" }), false);
  assert.equal(isCurrentGroupSender(target, { ...conversation, threadId: "group-b" }), false);
  assert.equal(isCurrentGroupSender(target, { ...conversation, account: { accountId: "account-b" } }), false);
  assert.equal(isCurrentGroupSender(target, { ...conversation, threadType: "USER" }), false);
  assert.equal(isCurrentGroupSender(target, null), false);
});

test("profile responses must match the sender and the source account", () => {
  const target = { userId: "sender-a", sourceAccountId: "account-a" };
  assert.equal(isMatchingSenderProfile(target, { ...target }), true);
  assert.equal(isMatchingSenderProfile(target, { ...target, userId: "sender-b" }), false);
  assert.equal(isMatchingSenderProfile(target, { ...target, sourceAccountId: "account-b" }), false);
  assert.equal(isMatchingSenderProfile(target, { userId: "sender-a" }), true);
});

const loadedEmpty = {
  isViewingOthers: false,
  inboxUnavailable: false,
  accountsLoading: false,
  accountsError: null,
  conversationsLoading: false,
  conversationsError: null,
  accountCount: 0,
  conversationCount: 0,
};

test("shows the no-account state only after both APIs loaded successfully", () => {
  assert.equal(shouldShowNoZaloAccount(loadedEmpty), true);
  assert.equal(shouldShowNoZaloAccount({ ...loadedEmpty, accountsLoading: true }), false);
  assert.equal(shouldShowNoZaloAccount({ ...loadedEmpty, conversationsLoading: true }), false);
  assert.equal(shouldShowNoZaloAccount({ ...loadedEmpty, accountsError: "failed" }), false);
  assert.equal(shouldShowNoZaloAccount({ ...loadedEmpty, conversationsError: "failed" }), false);
  assert.equal(shouldShowNoZaloAccount({ ...loadedEmpty, inboxUnavailable: true }), false);
});

test("does not confuse disconnected accounts or retained conversations with no account", () => {
  assert.equal(shouldShowNoZaloAccount({ ...loadedEmpty, accountCount: 1 }), false);
  assert.equal(shouldShowNoZaloAccount({ ...loadedEmpty, conversationCount: 1 }), false);
  assert.equal(shouldShowNoZaloAccount({ ...loadedEmpty, isViewingOthers: true }), false);
});



test("plain send requires provider confirmation, including HTTP 200 C1 failures", () => {
  for (const result of [{ sent: true, messageId: "provider-id" }, { sent: true, messageId: "provider-id", status: "SENT" }]) assert.doesNotThrow(() => assertConfirmedZaloSend(result));
  for (const result of [null, {}, { sent: false, messageId: null }, { sent: true, messageId: "" }, { sent: true, messageId: "   " }, { status: "SENDING" }, { status: "UNCERTAIN", sent: false }, { status: "FAILED", sent: false }, { status: "UNCERTAIN", sent: true, messageId: "provider-id" }]) assert.throws(() => assertConfirmedZaloSend(result));
  assert.throws(() => assertConfirmedZaloSend({ status: "FAILED", errorCode: "ZALO_ACCOUNT_OFFLINE" }), /mất kết nối/);
});
