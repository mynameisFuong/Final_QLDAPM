import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Use the project's existing compiler so these tests need no extra test runner.
const source = await readFile(new URL("../src/lib/api-client.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { ApiError, apiFetch } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText.replace('import { getToken } from "@/lib/auth-token-store";', 'const getToken = () => null;')).toString("base64")}`
);

/** Stubs the one fetch call apiFetch makes, with a raw body string. */
function respondWith({ status = 200, body = "" }) {
  globalThis.fetch = () =>
    Promise.resolve({
      headers: new Headers(),
      ok: status >= 200 && status < 300,
      status,
      text: () => Promise.resolve(body),
    });
}

test("returns the parsed body on a normal response", async () => {
  respondWith({ body: JSON.stringify({ conversations: [], inboxUnavailable: true }) });
  const result = await apiFetch("/api/zalo/inbox");
  assert.deepEqual(result, { conversations: [], inboxUnavailable: true });
});

// The regression this file exists for: a bare `null` body used to be handed
// back as a successful result, so the caller's first property read threw
// "Cannot read properties of null (reading 'inboxUnavailable')" with no clue
// about the real cause.
test("rejects a bare null body instead of returning null", async () => {
  respondWith({ body: "null" });
  await assert.rejects(() => apiFetch("/api/zalo/inbox"), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, "BAD_RESPONSE");
    return true;
  });
});

test("rejects an empty body on a 200", async () => {
  respondWith({ body: "" });
  await assert.rejects(() => apiFetch("/api/zalo/inbox"), ApiError);
});

test("rejects a truncated body, as a dropped connection would leave", async () => {
  respondWith({ body: '{"conversations": [{"id": "a"' });
  await assert.rejects(() => apiFetch("/api/zalo/inbox"), ApiError);
});

// The activity page-view route answers 204, so an empty body must stay valid
// there or every page view would start reporting an error.
test("accepts an empty body on a 204", async () => {
  respondWith({ status: 204, body: "" });
  assert.equal(await apiFetch("/api/activity/page-view"), null);
});

test("still surfaces the backend message on an error response", async () => {
  respondWith({ status: 503, body: JSON.stringify({ message: "Tài khoản Zalo đang offline." }) });
  await assert.rejects(() => apiFetch("/api/zalo/inbox"), (error) => {
    assert.equal(error.message, "Tài khoản Zalo đang offline.");
    assert.equal(error.status, 503);
    return true;
  });
});

test("falls back to a generic message when an error body is unreadable", async () => {
  respondWith({ status: 502, body: "<html>Bad Gateway</html>" });
  await assert.rejects(() => apiFetch("/api/zalo/inbox"), (error) => {
    assert.equal(error.status, 502);
    assert.ok(error.message.length > 0);
    return true;
  });
});

/** Queues one response per call, so a retry can see a different outcome. */
function respondInTurn(responses) {
  let index = 0;
  globalThis.fetch = () => {
    const { status = 200, body = "" } = responses[Math.min(index++, responses.length - 1)];
    return Promise.resolve({
      headers: new Headers(),
      ok: status >= 200 && status < 300,
      status,
      text: () => Promise.resolve(body),
    });
  };
  return () => index;
}

test("waits out a nick mid-relogin and retries the Zalo call", async () => {
  const calls = respondInTurn([
    { status: 503, body: JSON.stringify({ error: "ZALO_SESSION_OFFLINE", message: "offline" }) },
    { body: JSON.stringify({ status: "SENT" }) },
  ]);
  assert.deepEqual(await apiFetch("/api/zalo/inbox"), { status: "SENT" });
  assert.equal(calls(), 2);
});

test("does not retry a Zalo failure that is not a reconnect", async () => {
  const calls = respondInTurn([
    { status: 400, body: JSON.stringify({ code: "BAD_REQUEST", message: "sai" }) },
  ]);
  await assert.rejects(() => apiFetch("/api/zalo/inbox"), { status: 400 });
  assert.equal(calls(), 1);
});

test("leaves non-Zalo endpoints to fail on the first try", async () => {
  const calls = respondInTurn([
    { status: 503, body: JSON.stringify({ error: "ZALO_SESSION_OFFLINE", message: "offline" }) },
  ]);
  await assert.rejects(() => apiFetch("/api/facebook/inbox"), { status: 503 });
  assert.equal(calls(), 1);
});

test("preserves Retry-After on an HTML rate-limit response", async () => {
  globalThis.fetch = async () => new Response("Too many requests", {
    status: 429, headers: { "Retry-After": "90" },
  });
  await assert.rejects(() => apiFetch("/api/zalo/bulk-campaigns/accounts"), {
    status: 429, retryAfter: "90",
  });
});
