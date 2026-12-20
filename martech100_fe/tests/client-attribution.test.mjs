import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

async function load(path, imports = {}, globals = {}) {
  const source = await readFile(new URL(`../src/${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, require(id) { if (id === "server-only") return {}; if (id in imports) return imports[id]; throw new Error(id); },
    Headers, Response, AbortSignal, AbortController, setTimeout, clearTimeout,
    process: { env: { BACKEND_API_URL: "http://127.0.0.1:4000" } }, ...globals,
  });
  return exports;
}
const attribution = await load("lib/client-ip.ts");
const incoming = new Headers({
  authorization: "Bearer test-token", "x-forwarded-for": "103.56.160.35, 127.0.0.1", "user-agent": "Browser test", cookie: "private",
});

test("preserves the original client through a proxy chain without copying credentials", () => {
  const out = attribution.getClientAttributionHeaders(incoming);
  assert.equal(out["X-Forwarded-For"], "103.56.160.35");
  assert.equal(out["User-Agent"], "Browser test");
  assert.equal(out.cookie, undefined);
  assert.equal(out.authorization, undefined);
});
test("falls back to x-real-ip for an empty forwarding header and leaves missing IP unknown", () => {
  assert.equal(attribution.getClientIp(new Headers({ "x-forwarded-for": " , ", "x-real-ip": "222.252.22.70" })), "222.252.22.70");
  assert.equal(attribution.getClientIp(new Headers()), null);
});
for (const kind of ["facebook", "zalo"]) {
  test(`${kind} integration proxy forwards browser attribution to the backend`, async () => {
    let outgoing;
    const lib = await load(`lib/${kind === "facebook" ? "facebook-backend" : "zalo-integration-backend"}.ts`, {
      "@/lib/client-ip": attribution,
      "next/headers": { headers: async () => incoming },
      "@/lib/api-server": { getApiToken: async () => "test-token" },
      "next/server": { NextResponse: Response },
    }, { fetch: async (_url, init) => { outgoing = new Headers(init.headers); return Response.json({ connected: true }); } });
    if (kind === "facebook") await lib.requestFacebookBackend("/api/v1/facebook/connections", "GET");
    else await lib.forwardZaloIntegrationRequest("/integrations/zalo-personal", "GET");
    assert.equal(outgoing.get("x-forwarded-for"), "103.56.160.35");
    assert.equal(outgoing.get("user-agent"), "Browser test");
    assert.equal(outgoing.get("authorization"), "Bearer test-token");
  });
}
for (const [path, method, request, context] of [
  ["app/api/zalo/inbox/messages/[messageId]/file/route.ts", "GET", { headers: incoming, signal: new AbortController().signal }, { params: Promise.resolve({ messageId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" }) }],
  ["app/api/tiktok/posting/jobs/[jobId]/chunks/[index]/route.ts", "PUT", { headers: incoming, arrayBuffer: async () => new ArrayBuffer(10) }, { params: Promise.resolve({ jobId: "job-a", index: "0" }) }],
  ["app/api/zalo/bulk-campaigns/[...path]/route.ts", "GET", { headers: incoming, signal: new AbortController().signal, nextUrl: { search: "" } }, { params: Promise.resolve({ path: ["template"] }) }],
]) {
  test(`raw proxy ${path} preserves browser attribution`, async () => {
    let outgoing;
    const route = await load(path, {
      "@/lib/client-ip": attribution,
      "next/server": { NextResponse: Response },
      "@/lib/api-server": { getApiBaseUrl: () => "http://127.0.0.1:4000", getApiToken: async () => "test-token" },
      "@/lib/zalo-integration-backend": {},
    }, { fetch: async (_url, init) => { outgoing = new Headers(init.headers); return Response.json({ ok: true }); } });
    await route[method](request, context);
    assert.equal(outgoing.get("x-forwarded-for"), "103.56.160.35");
    assert.equal(outgoing.get("user-agent"), "Browser test");
  });
}
