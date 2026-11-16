import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/app/workspace/zalo/zalo-inbox-dashboard.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("dashboard.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let sendCallback;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "handleSend") {
    sendCallback = node.initializer.arguments[0].getText(ast);
  }
  ts.forEachChild(node, visit);
}
visit(ast);
assert.ok(sendCallback, "Test the real merged handler, not a copied implementation");
const names = ["selectedConversation", "draft", "attachment", "replyTarget", "sending", "sendInFlightRef", "focusComposer", "setSendError", "setSending", "setDraft", "clearAttachment", "sendAttemptRef", "replyAttemptRef", "apiFetch", "isConfirmedZaloAction", "selectedIdRef", "setReplyTarget", "sendMemberZaloMessage", "org", "setConversations", "loadConversations", "ApiError", "ZALO_RECONNECTING_CODE", "RECONNECT_RETRY_DELAY_MS", "window", "RECONNECT_RETRY_MAX_ATTEMPTS", "assertConfirmedZaloSend"];
async function loadModule(code) {
  const { outputText } = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}
const { createHandler } = await loadModule(`export function createHandler(env) { const {${[...names, "setAttachment"].join(",")}} = env; return ${sendCallback}; }`);
const { assertConfirmedZaloSend, isConfirmedZaloAction, shouldSubmitZaloKey } = await loadModule(await readFile(new URL("../src/app/workspace/zalo/zalo-inbox-state.ts", import.meta.url), "utf8"));
class ApiError extends Error { constructor(code) { super(code); this.code = code; } }
function setup(overrides = {}) {
  const conversation = { conversationId: "conversation", threadId: "thread", account: { accountId: "account", connected: true }, messages: [] };
  const state = { draft: "hello", conversations: [conversation], errors: [], focuses: 0, sends: [], sending: false };
  const env = {
    selectedConversation: conversation, draft: state.draft, attachment: null, replyTarget: null, sending: false,
    sendInFlightRef: { current: false }, sendAttemptRef: { current: null }, replyAttemptRef: { current: null }, selectedIdRef: { current: conversation.conversationId },
    focusComposer: () => state.focuses++, setSendError: (error) => state.errors.push(error), setSending: (value) => { state.sending = value; },
    setDraft: (value) => { state.draft = typeof value === "function" ? value(state.draft) : value; }, clearAttachment() {}, setAttachment() {}, setReplyTarget() {},
    setConversations: (update) => { state.conversations = update(state.conversations); }, loadConversations: async () => {},
    apiFetch: async (url, init) => { state.sends.push({ url, init }); return { sent: true, messageId: "provider-id", status: "SENT" }; },
    sendMemberZaloMessage: async () => { throw new Error("Unexpected member send"); }, org: null,
    assertConfirmedZaloSend, isConfirmedZaloAction, ApiError, ZALO_RECONNECTING_CODE: "RECONNECTING", RECONNECT_RETRY_DELAY_MS: 1, RECONNECT_RETRY_MAX_ATTEMPTS: 2,
    window: { setTimeout: (callback) => { callback(); } }, ...overrides,
  };
  return { env, state, handler: createHandler(env) };
}

test("merged sender blocks concurrent Enter and retains composer focus and requestId", async () => {
  let finish;
  const fixture = setup();
  fixture.env.apiFetch = async (url, init) => {
    fixture.state.sends.push({ url, init });
    return new Promise((resolve) => { finish = resolve; });
  };
  const handler = createHandler(fixture.env);
  const first = handler();
  await handler();
  assert.equal(fixture.state.sends.length, 1);
  assert.ok(JSON.parse(fixture.state.sends[0].init.body).requestId);
  assert.equal(fixture.state.draft, "");
  finish({ sent: true, messageId: "provider-id" });
  await first;
  assert.equal(fixture.env.sendInFlightRef.current, false);
  assert.equal(fixture.state.sending, false);
  assert.ok(fixture.state.focuses >= 2);
});

test("reconnect retry reuses the request and removes pending bubble after confirmation", async () => {
  const fixture = setup();
  const requests = [];
  fixture.env.apiFetch = async (_url, init) => {
    requests.push(JSON.parse(init.body));
    if (requests.length === 1) throw new ApiError("RECONNECTING");
    assert.equal(fixture.state.conversations[0].messages.filter((message) => message.pending).length, 1);
    return { sent: true, messageId: "provider-id" };
  };
  await createHandler(fixture.env)();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].requestId, requests[1].requestId);
  assert.equal(fixture.state.conversations[0].messages.length, 0);
  assert.equal(fixture.env.sendAttemptRef.current, null);
});

test("unconfirmed send restores draft without retrying or claiming success", async () => {
  const fixture = setup({ apiFetch: async () => ({ status: "UNCERTAIN", sent: false }) });
  await fixture.handler();
  assert.equal(fixture.state.draft, "hello");
  assert.ok(fixture.state.errors.at(-1));
  assert.ok(fixture.env.sendAttemptRef.current?.requestId);
  assert.equal(fixture.env.sendInFlightRef.current, false);
});

test("organization member send retains the scoped endpoint rather than own inbox", async () => {
  const calls = [];
  const fixture = setup({ org: { organization: { id: "org" } }, sendMemberZaloMessage: async (...args) => { calls.push(args); } });
  fixture.env.selectedConversation.viewedAsUserId = "member";
  await fixture.handler();
  assert.equal(fixture.state.sends.length, 0);
  assert.deepEqual(calls, [["org", "member", { accountId: "account", threadId: "thread", message: "hello", file: undefined }]]);
});

test("reply retains quote endpoint and its idempotency key", async () => {
  const fixture = setup({ replyTarget: { conversationId: "conversation", message: { messageId: "quoted", canQuote: true } } });
  await fixture.handler();
  assert.equal(fixture.state.sends[0].url, "/api/zalo/inbox/messages/quoted/reply");
  assert.ok(JSON.parse(fixture.state.sends[0].init.body).requestId);
  assert.equal(fixture.env.replyAttemptRef.current, null);
});

test("failed file send restores attachment and does not steal focus from another chat", async () => {
  const file = new File(["image"], "photo.png", { type: "image/png" });
  let restored;
  const fixture = setup({ attachment: file, setAttachment: (update) => { restored = update(null); } });
  fixture.env.apiFetch = async (_url, init) => {
    assert.ok(init.body instanceof FormData);
    assert.ok(init.body.get("requestId"));
    throw new Error("offline");
  };
  await createHandler(fixture.env)();
  assert.equal(restored, file);
  const next = setup();
  next.env.apiFetch = async () => {
    next.env.selectedIdRef.current = "another-chat";
    return { sent: true, messageId: "provider-id" };
  };
  await createHandler(next.env)();
  assert.equal(next.state.focuses, 1);
});

test("merged inbox keeps CRM, tags, history, scoped actions and a single drop handler", () => {
  for (const feature of ["ZaloCustomerContext", "ZaloSharedMedia", "setMemberConversationTags", "loadOlderMessages", "handleUndo", "ZaloMessageActions", "mergeZaloMessagePages"]) assert.ok(source.includes(feature), feature);
  assert.equal((source.match(/onDrop=/g) ?? []).length, 1);
  assert.ok(source.includes('aria-label="Thao tác tin nhắn"'));
});

test("successive confirmed sends unlock the composer and use distinct request IDs", async () => {
  const fixture = setup();
  await fixture.handler();
  await fixture.handler();
  assert.equal(fixture.state.sends.length, 2);
  assert.notEqual(JSON.parse(fixture.state.sends[0].init.body).requestId, JSON.parse(fixture.state.sends[1].init.body).requestId);
  assert.equal(fixture.env.sendInFlightRef.current, false);
});

const composerSource = await readFile(new URL("../src/app/workspace/zalo/zalo-chat-composer.tsx", import.meta.url), "utf8");
const composerAst = ts.createSourceFile("composer.tsx", composerSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let keyCallback;
function visitComposer(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(composerAst) === "handleKeyDown") keyCallback = node.initializer.getText(composerAst);
  ts.forEachChild(node, visitComposer);
}
visitComposer(composerAst);
assert.ok(keyCallback);
const keyNames = ["showStickerTray", "keyboardSelectingSticker", "visibleStickers", "setKeyboardSelectingSticker", "setSelectedSticker", "selectedSticker", "chooseSticker", "emojiOpen", "stickerOpen", "matchedStickers", "setEmojiOpen", "setStickerOpen", "shouldSubmitZaloKey", "onSend"];
const { createKeyHandler } = await loadModule(`export function createKeyHandler(env) { const {${keyNames.join(",")}} = env; return ${keyCallback}; }`);
function keyFixture(overrides = {}) {
  const state = { sends: 0, stickers: [], prevented: 0 };
  const env = { showStickerTray: false, keyboardSelectingSticker: false, visibleStickers: [], selectedSticker: 1, emojiOpen: false, stickerOpen: false, matchedStickers: [], setKeyboardSelectingSticker() {}, setSelectedSticker() {}, setEmojiOpen() {}, setStickerOpen() {}, shouldSubmitZaloKey, onSend: () => state.sends++, chooseSticker: (index) => state.stickers.push(index), ...overrides };
  const key = (options = {}) => createKeyHandler(env)({ key: "Enter", shiftKey: false, repeat: false, nativeEvent: { isComposing: false }, preventDefault: () => state.prevented++, ...options });
  return { state, key };
}

test("actual composer Enter handler preserves Shift+Enter and IME and blocks key repeat", () => {
  const fixture = keyFixture();
  fixture.key();
  fixture.key({ repeat: true });
  fixture.key({ shiftKey: true });
  fixture.key({ nativeEvent: { isComposing: true } });
  assert.equal(fixture.state.sends, 1);
  assert.equal(fixture.state.prevented, 2);
});

test("sticker selection Enter chooses the sticker without sending; Shift+Enter still adds a line", () => {
  const fixture = keyFixture({ showStickerTray: true, keyboardSelectingSticker: true, visibleStickers: [{}, {}] });
  fixture.key({ shiftKey: true });
  assert.equal(fixture.state.prevented, 0);
  fixture.key();
  assert.deepEqual(fixture.state.stickers, [1]);
  assert.equal(fixture.state.sends, 0);
});
