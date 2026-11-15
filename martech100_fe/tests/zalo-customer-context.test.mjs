import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function moduleFrom(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}
const customer = await moduleFrom("../src/app/workspace/zalo/zalo-customer-data.ts");
const state = await moduleFrom("../src/app/workspace/zalo/zalo-inbox-state.ts");
class ApiAuthError extends Error { constructor(status) { super("denied"); this.status = status; } }
const profile = { id: "crm", name: "Same name", assignedTo: "employee", tags: [], identities: [{ id: "identity", channel: "ZALO", accountId: "account", externalId: "customer", source: null }] };
const conversation = { threadType: "USER", threadId: "customer", account: { accountId: "account" } };

async function route(upstream) {
  const source = await readFile(new URL("../src/app/api/zalo/inbox/conversations/[conversationId]/customer/route.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exported = {};
  new Function("require", "exports", outputText)((name) => {
    if (name === "next/server") return { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } };
    if (name === "@/lib/api-server") return { ApiAuthError, fetchFromApi: upstream, apiErrorResponse: (error) => error instanceof ApiAuthError ? { status: error.status } : null };
    if (name.endsWith("zalo-customer-data")) return customer;
    throw Error(name);
  }, exported);
  return exported;
}
const context = { params: Promise.resolve({ conversationId: "conversation" }) };

test("CRM matches exact Zalo account and customer, never names or other channels", () => {
  assert.equal(customer.matchesCustomerIdentity(profile, "account", "customer"), true);
  assert.equal(customer.matchesCustomerIdentity(profile, "different-account", "customer"), false);
  assert.equal(customer.matchesCustomerIdentity(profile, "account", "other-customer"), false);
  assert.equal(customer.matchesCustomerIdentity({ ...profile, identities: [{ ...profile.identities[0], channel: "FACEBOOK" }] }, "account", "customer"), false);
});
test("history and SSE refreshes retain old pages, replace existing messages, and never duplicate ids", () => {
  const old = { id: "old", sentAt: "2026-10-01T01:00:00Z" };
  const latest = { id: "new", sentAt: "2026-10-02T01:00:00Z", body: "initial" };
  const merged = state.mergeZaloMessagePages([old, latest], [{ ...latest, body: "updated" }, latest, { ...latest, body: "final" }]);
  assert.deepEqual(merged, [old, { ...latest, body: "final" }]);
});
test("only a non-repeated Enter submits; Shift+Enter and IME never submit", () => {
  assert.equal(state.shouldSubmitZaloKey("Enter", false, false, false), true);
  for (const args of [["Enter", true, false, false], ["Enter", false, true, false], ["Enter", false, false, true], ["a", false, false, false]]) assert.equal(state.shouldSubmitZaloKey(...args), false);
});
test("customer route paginates and only performs ACL-scoped GETs", async () => {
  const calls = [];
  const r = await route(async (path, init) => {
    calls.push(path); assert.equal(init.method, undefined);
    if (path.startsWith("/inbox/")) return conversation;
    if (path.includes("page=1") && path.startsWith("/crm/profiles?")) return { items: [], total: 101 };
    if (path.startsWith("/crm/profiles?")) return { items: [profile], total: 101 };
    if (path.includes("/notes")) return { items: [], total: 0 };
    if (path.includes("/interactions")) return { items: [], nextCursor: null };
    if (path.endsWith("/assignees")) return [{ id: "employee", username: "real employee" }];
    throw Error(path);
  });
  const result = await r.GET({}, context);
  assert.equal(result.status, 200); assert.equal(result.body.profile.id, "crm"); assert.equal(result.body.assignee, "real employee");
  assert.equal(calls[0], "/inbox/zalo/conversations/conversation"); assert.equal(calls.some((path) => path.endsWith("page=2")), true);
});
test("unlinked CRM remains absent; groups are not treated as individual customers", async () => {
  let r = await route(async (path) => path.startsWith("/inbox/") ? conversation : { items: [], total: 0 });
  assert.equal((await r.GET({}, context)).body.profile, null);
  r = await route(async () => ({ ...conversation, threadType: "GROUP" }));
  assert.equal((await r.GET({}, context)).status, 400);
});
test("partial failures stay unknown and authorization failures propagate", async () => {
  const upstream = async (path) => {
    if (path.startsWith("/inbox/")) return conversation;
    if (path.startsWith("/crm/profiles?")) return { items: [profile], total: 1 };
    throw Error("unavailable");
  };
  let r = await route(upstream); const result = await r.GET({}, context);
  assert.equal(result.body.notes, null); assert.equal(result.body.interactions, null); assert.equal(result.body.errors.length, 3);
  r = await route(async () => { throw new ApiAuthError(403); });
  assert.equal((await r.GET({}, context)).status, 403);
});
