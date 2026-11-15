import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Test doubles are confined to proxy tests; the Inbox never receives mock data.
async function loadRoute(relativePath, upstream) {
  const source = await readFile(new URL(`../src/app/api/zalo/inbox/${relativePath}/route.ts`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exported = {};
  const requireDependency = (name) => {
    if (name === "next/server") return { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } };
    if (name === "@/lib/api-server") return {
      fetchFromApi: upstream,
      apiErrorResponse: (error) => error.status ? { body: { error: error.message }, status: error.status } : null,
    };
    throw new Error(`Unexpected dependency ${name}`);
  };
  new Function("require", "exports", outputText)(requireDependency, exported);
  return exported;
}

test("reply proxy forwards only actual backend DTO and confirmed result", async () => {
  const requestId = "2c451db1-d8ab-42ef-a6c5-04b66d501724";
  const route = await loadRoute("messages/[messageId]/reply", async (path, init) => {
    assert.equal(path, "/inbox/zalo/messages/message%2Fid/reply");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body), { requestId, message: "reply text" });
    return { sent: true, messageId: "confirmed-id" };
  });
  const result = await route.POST({ json: async () => ({ requestId, message: "reply text", accountId: "must-not-forward" }) }, { params: Promise.resolve({ messageId: "message/id" }) });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { sent: true, messageId: "confirmed-id" });
});

test("reaction forwards idempotency key and preserves offline failure without claiming success", async () => {
  const route = await loadRoute("messages/[messageId]/reaction", async (_path, init) => {
    assert.deepEqual(JSON.parse(init.body), { icon: "/-heart", requestId: "request-key" });
    throw Object.assign(new Error("Zalo offline"), { status: 503 });
  });
  const result = await route.POST({ json: async () => ({ icon: "/-heart", requestId: "request-key" }) }, { params: Promise.resolve({ messageId: "message-id" }) });
  assert.equal(result.status, 503);
  assert.deepEqual(result.body, { error: "Zalo offline" });
});

test("message context proxy retains both conversation and message scope", async () => {
  const route = await loadRoute("conversations/[conversationId]/messages/[messageId]/context", async (path) => {
    assert.equal(path, "/inbox/zalo/conversations/conversation%2Fa/messages/message%2Fb/context?limit=20");
    return { conversationId: "conversation/a", sourceAccountId: "account", messages: [] };
  });
  const result = await route.GET({}, { params: Promise.resolve({ conversationId: "conversation/a", messageId: "message/b" }) });
  assert.equal(result.body.sourceAccountId, "account");
});

test("Phase A recall and forward require explicit DTO and preserve backend confirmation", async () => {
  const recall = await loadRoute("messages/[messageId]/recall", async (path, init) => {
    assert.equal(path, "/inbox/zalo/messages/message%2Fid/recall");
    assert.deepEqual(JSON.parse(init.body), { requestId: "request-id", confirm: true, mode: "EVERYONE" });
    return { mode: "EVERYONE", undoneAt: "2026-10-09T00:00:00Z" };
  });
  assert.equal((await recall.POST({ json: async () => ({ requestId: "request-id", confirm: true, mode: "EVERYONE" }) }, { params: Promise.resolve({ messageId: "message/id" }) })).body.mode, "EVERYONE");
  const forward = await loadRoute("messages/[messageId]/forward", async (path, init) => {
    assert.equal(path, "/inbox/zalo/messages/id/forward");
    assert.deepEqual(JSON.parse(init.body), { requestId: "request-id", confirm: true, destinationConversationId: "target" });
    return { forwarded: true, messageId: "confirmed" };
  });
  assert.equal((await forward.POST({ json: async () => ({ requestId: "request-id", confirm: true, destinationConversationId: "target" }) }, { params: Promise.resolve({ messageId: "id" }) })).body.messageId, "confirmed");
});

test("Phase A pins and upload proxy use real backend routes", async () => {
  const pin = await loadRoute("messages/[messageId]/pin", async (path, init) => {
    assert.equal(path, "/inbox/zalo/messages/id/pin");
    return { mode: "LOCAL", method: init.method };
  });
  assert.equal((await pin.POST({}, { params: Promise.resolve({ messageId: "id" }) })).body.method, "POST");
  assert.equal((await pin.DELETE({}, { params: Promise.resolve({ messageId: "id" }) })).body.method, "DELETE");
  const files = await loadRoute("files", async (path, init) => {
    assert.equal(path, "/inbox/zalo/files");
    assert.equal(init.method, "POST");
    assert.equal(init.body.get("confirm"), "true");
    return { files: [{ index: 0, status: "SUCCESS", messageId: "ack" }] };
  });
  const form = new FormData(); form.set("confirm", "true");
  assert.equal((await files.POST({ formData: async () => form })).body.files[0].messageId, "ack");
});

test("Phase A reloads LOCAL pins and checks uncertain actions without another write", async () => {
  const pins = await loadRoute("conversations/[conversationId]/pins", async (path) => {
    assert.equal(path, "/inbox/zalo/conversations/conversation%2Fid/pins?limit=20");
    return { mode: "LOCAL", sourceAccountId: "account", items: [{ messageId: "message" }] };
  });
  const page = await pins.GET({ nextUrl: { searchParams: new URLSearchParams("limit=20") } }, { params: Promise.resolve({ conversationId: "conversation/id" }) });
  assert.equal(page.body.items[0].messageId, "message");
  const status = await loadRoute("actions/[requestId]", async (path) => {
    assert.equal(path, "/inbox/zalo/actions/request%2Fid");
    return { status: "UNCERTAIN", result: { files: [{ status: "PENDING" }] } };
  });
  assert.equal((await status.GET({}, { params: Promise.resolve({ requestId: "request/id" }) })).body.status, "UNCERTAIN");
});


test("plain text proxy preserves requestId and never changes an uncertain send into success", async () => {
  const requestId = "2c451db1-d8ab-42ef-a6c5-04b66d501724";
  const route = await loadRoute("", async (path, init) => {
    assert.equal(path, "/inbox/zalo/messages");
    assert.deepEqual(JSON.parse(init.body), { accountId: "account", threadId: "thread", message: "text", requestId });
    return { status: "UNCERTAIN", sent: false, messageId: null, requestId };
  });
  const result = await route.POST({ headers: new Headers({ "content-type": "application/json" }), json: async () => ({ accountId: "account", threadId: "thread", message: "text", requestId }) });
  assert.equal(result.body.status, "UNCERTAIN");
  assert.equal(result.body.sent, false);
});
