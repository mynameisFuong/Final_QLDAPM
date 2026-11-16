import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import ts from "typescript";

async function parse(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
function find(ast, predicate) {
  const matches = [];
  function visit(node) {
    if (predicate(node)) matches.push(node);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return matches;
}
async function factory(names, body) {
  const { outputText } = ts.transpileModule(`export function create(env) { const {${names.join(",")}} = env; ${body} }`, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`)).create;
}
const dashboard = await parse("../src/app/workspace/zalo/dashboard/zalo-dashboard.tsx");
const scopes = [
  { api: "getZaloDashboard", setter: "setData", resultSetter: "setLoadResult", key: "requestKey", result: { totals: {} } },
  { api: "getZaloDashboardDaily", setter: "setDaily", resultSetter: "setDailyLoadResult", key: "dailyRequestKey", result: { daily: [1] } },
];
for (const scope of scopes) {
  const effect = find(dashboard, (node) => ts.isCallExpression(node) && node.expression.getText(dashboard) === "useEffect" && node.arguments[0].getText(dashboard).includes(`${scope.api}(`))[0];
  assert.ok(effect);
  scope.create = await factory(["org", "tagId", "dateRange", "accountFilterIds", "ownerFilterIds", scope.api, scope.setter, scope.resultSetter, scope.key], `return ${effect.arguments[0].getText(dashboard)};`);
}
function environment(scope, updates, api) {
  return {
    org: { organization: { id: "org" } }, tagId: "tag", dateRange: { from: "2026-10-01", to: "2026-10-13" }, accountFilterIds: ["account"], ownerFilterIds: ["owner"],
    [scope.api]: api, [scope.setter]: (value) => updates.push(value), [scope.resultSetter]: (value) => updates.push(value), [scope.key]: [],
  };
}

test("dashboard effects preserve API scopes and update state only after async completion", async () => {
  for (const scope of scopes) {
    const calls = [], updates = [];
    const env = environment(scope, updates, async (...args) => { calls.push(args); return scope.result; });
    scope.create(env)();
    assert.equal(updates.length, 0);
    await setImmediate();
    assert.equal(calls[0][0], "org");
    assert.deepEqual(calls[0][1], { tagId: "tag", dateFrom: "2026-10-01", dateTo: "2026-10-13", ...(scope.api.endsWith("Daily") ? { accountIds: ["account"], ownerUserIds: ["owner"] } : {}) });
    assert.deepEqual(updates, [scope.api.endsWith("Daily") ? scope.result.daily : scope.result, { key: env[scope.key], error: null }]);
  }
});

test("dashboard cleanup ignores stale requests and failures remain scoped", async () => {
  for (const scope of scopes) {
    const updates = [];
    let complete;
    const env = environment(scope, updates, () => new Promise((resolve) => { complete = resolve; }));
    const cleanup = scope.create(env)();
    cleanup();
    complete(scope.result);
    await setImmediate();
    assert.deepEqual(updates, []);
    env[scope.api] = async () => { throw new Error("API unavailable"); };
    scope.create(env)();
    await setImmediate();
    assert.deepEqual(updates, [{ key: env[scope.key], error: "API unavailable" }]);
  }
});

test("dashboard derives loading and hides errors from old filter scopes", async () => {
  const names = ["loading", "error", "dailyLoading", "dailyError"];
  const declarations = names.map((name) => find(dashboard, (node) => ts.isVariableDeclaration(node) && node.name.getText(dashboard) === name)[0]);
  const derive = await factory(["loadResult", "dailyLoadResult", "requestKey", "dailyRequestKey"], `${declarations.map((node) => `const ${node.getText(dashboard)};`).join("\n")} return {${names.join(",")}};`);
  const key = [], dailyKey = [];
  const env = { requestKey: key, dailyRequestKey: dailyKey, loadResult: { key, error: "old failure" }, dailyLoadResult: { key: dailyKey, error: null } };
  assert.equal(derive(env).loading, false);
  const result = derive({ ...env, requestKey: [], dailyRequestKey: [] });
  assert.deepEqual(result, { loading: true, error: null, dailyLoading: true, dailyError: null });
});

test("401 guard keeps auth and Facebook exceptions and reloads the same local login URL", async () => {
  const guard = await parse("../src/lib/auth-redirect-guard.ts");
  const declarations = find(guard, (node) => ts.isFunctionDeclaration(node) && ["handleUnauthorized", "resolvePath", "readErrorCode"].includes(node.name?.text));
  const makeGuard = await factory(["window", "FACEBOOK_TOKEN_EXPIRED_CODE", "AUTH_EXEMPT_PATHS"], `${declarations.map((node) => node.getText(guard)).join("\n")} return handleUnauthorized;`);
  const redirects = [];
  const location = { origin: "http://localhost:3030", pathname: "/workspace/zalo", assign: (url) => redirects.push(url) };
  const handle = makeGuard({ window: { location }, FACEBOOK_TOKEN_EXPIRED_CODE: "EXPIRED", AUTH_EXEMPT_PATHS: new Set(["/api/auth/me", "/api/auth/login", "/api/auth/register", "/api/auth/logout"]) });
  await handle("/api/auth/me", Response.json({ code: "UNAUTHORIZED" }));
  await handle("/api/facebook/inbox", Response.json({ code: "EXPIRED" }));
  await handle("/workspace/zalo", Response.json({}));
  assert.deepEqual(redirects, []);
  await handle("/api/zalo/inbox", Response.json({ code: "UNAUTHORIZED" }));
  assert.deepEqual(redirects, ["http://localhost:3030/login"]);
  location.pathname = "/login";
  await handle("/api/zalo/inbox", Response.json({}));
  assert.equal(redirects.length, 1);
});
