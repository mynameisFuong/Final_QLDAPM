import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(relativePath, stubs = {}) {
  const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const result = { exports: {} };
  vm.runInNewContext(code, {
    module: result,
    exports: result.exports,
    require: (id) => stubs[id] ?? {},
    URL,
    URLSearchParams,
    Response,
    Date,
    Set,
  });
  return result.exports;
}

const {
  connectionUrl,
  dedupeRows,
  getPageNumbers,
  mapFacebookPage,
  mapTikTokAccount,
  mapYouTubeChannel,
  mapZaloOAuthConnection,
  mapZaloPersonalAccount,
  needsAttention,
  paginateRows,
  partitionRows,
} = loadTsModule("../src/app/platforms/connections/connection-sources.ts");

test("maps Zalo personal statuses distinctly including reconnecting and expired", () => {
  assert.equal(
    mapZaloPersonalAccount({ accountId: "z1", connected: true, status: "connected", displayName: "A" }).status,
    "connected",
  );
  assert.equal(
    mapZaloPersonalAccount({ accountId: "z2", connected: false, status: "reconnecting", displayName: "B" }).status,
    "reconnecting",
  );
  assert.equal(
    mapZaloPersonalAccount({ accountId: "z3", connected: false, status: "waiting_for_qr_scan" }).status,
    "checking",
  );
  assert.equal(
    mapZaloPersonalAccount({ accountId: "z4", connected: false, status: "expired" }).status,
    "expired",
  );
  assert.equal(
    mapZaloPersonalAccount({ accountId: "z5", connected: false, status: "auth_required" }).status,
    "needsReconnect",
  );
  assert.equal(
    mapZaloPersonalAccount({
      accountId: "z6",
      connected: true,
      status: "connected",
      statusCheckError: "TIMEOUT",
    }).status,
    "unknown",
  );
});

test("maps Zalo OAuth only when connected or previously linked", () => {
  assert.equal(mapZaloOAuthConnection({ connected: false, configured: true }), null);
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        mapZaloOAuthConnection({
          connected: true,
          configured: true,
          zaloUserId: "u123",
          zaloName: "Zalo User",
        }),
      ),
    ),
    { id: "u123", name: "Zalo User", kind: "zaloOAuth", status: "connected" },
  );
});

test("distinguishes Facebook credential failure from missing Page access", () => {
  const missingCred = mapFacebookPage({
    internalPageId: "p1",
    facebookPageId: "fb1",
    name: "Page A",
    permissionStatus: "APPROVED",
    credentialStatus: "UNAVAILABLE",
  });
  const pendingAccess = mapFacebookPage({
    internalPageId: "p2",
    facebookPageId: "fb2",
    name: "Page B",
    permissionStatus: "NONE",
    credentialStatus: "CONNECTED",
  });
  const approved = mapFacebookPage({
    internalPageId: "p3",
    facebookPageId: "fb3",
    name: "Page C",
    permissionStatus: "APPROVED",
    credentialStatus: "CONNECTED",
  });

  assert.equal(missingCred.status, "needsReconnect");
  assert.equal(pendingAccess.status, "noAccess");
  assert.equal(approved.status, "connected");
  assert.equal(needsAttention(missingCred.status), true);
  assert.equal(needsAttention(pendingAccess.status), false);
});

test("maps TikTok OAuth, expired refresh token, and public crawl tracking", () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  assert.equal(
    mapTikTokAccount(
      { openId: "tt1", displayName: "Public", connectionType: "PUBLIC_CRAWL" },
      now,
    ).status,
    "publicTracking",
  );
  assert.equal(
    mapTikTokAccount(
      {
        openId: "tt2",
        displayName: "Expired OAuth",
        connectionType: "OAUTH",
        refreshExpiresAt: "2026-12-01T00:00:00.000Z",
      },
      now,
    ).status,
    "expired",
  );
  assert.equal(
    mapTikTokAccount(
      {
        openId: "tt3",
        displayName: "Active OAuth",
        connectionType: "OAUTH",
        refreshExpiresAt: "2026-12-10T00:00:00.000Z",
      },
      now,
    ).status,
    "connected",
  );
});

test("maps YouTube OAuth channels as connected and public-only channels as publicTracking", () => {
  assert.equal(
    mapYouTubeChannel({ id: "UC1", title: "OAuth Channel", managementStatus: "CONNECTED" }).status,
    "connected",
  );
  assert.equal(
    mapYouTubeChannel({ id: "UC2", title: "Public Channel", managementStatus: "PUBLIC_ONLY" }).status,
    "publicTracking",
  );
});

test("deduplicates accounts and partitions Cần xử lý above remaining rows", () => {
  const deduped = dedupeRows([
    { key: "facebook:p1", status: "needsReconnect" },
    { key: "facebook:p1", status: "needsReconnect" },
    { key: "tiktok:t1", status: "publicTracking" },
    { key: "zalo-personal:z1", status: "expired" },
    { key: "zalo-personal:z2", status: "reconnecting" },
    { key: "youtube:y1", status: "unknown" },
  ]);
  assert.equal(deduped.length, 5);

  const { attention, remaining } = partitionRows(deduped);
  assert.deepEqual(
    JSON.parse(JSON.stringify(attention.map((r) => r.key))),
    ["facebook:p1", "zalo-personal:z1", "youtube:y1"],
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(remaining.map((r) => r.key))),
    ["tiktok:t1", "zalo-personal:z2"],
  );
});

test("connectionUrl preserves active platform filter when opening and closing manage", () => {
  assert.equal(connectionUrl("all"), "/platforms/connections?platform=all");
  assert.equal(
    connectionUrl("all", "tiktok"),
    "/platforms/connections?platform=all&manage=tiktok",
  );
  assert.equal(
    connectionUrl("tiktok", "tiktok"),
    "/platforms/connections?platform=tiktok&manage=tiktok",
  );
});

test("TikTok OAuth callbacks redirect relatively without leaking localhost and handle denial vs error", async () => {
  const oauthCallback = loadTsModule(
    "../src/app/api/tiktok/oauth/callback/route.ts",
    {
      "@/lib/backend-api": {
        backendFetch: async () => ({ connected: true, account: "Shop A" }),
      },
    },
  );
  const businessCallback = loadTsModule(
    "../src/app/api/tiktok/business/oauth/callback/route.ts",
    {
      "@/lib/backend-api": {
        backendFetch: async () => ({ connected: true, openId: "tt1" }),
      },
    },
  );

  const makeReq = (urlStr) => ({ url: urlStr, nextUrl: new URL(urlStr) });

  const okRes = await oauthCallback.GET(
    makeReq("http://localhost:3030/api/tiktok/oauth/callback?code=c1&state=s1"),
  );
  assert.equal(okRes.status, 303);
  assert.equal(
    okRes.headers.get("location"),
    "/platforms/connections?platform=tiktok&manage=tiktok&connected=1&account=Shop+A",
  );

  const deniedRes = await oauthCallback.GET(
    makeReq("http://localhost:3030/api/tiktok/oauth/callback?error=access_denied"),
  );
  assert.equal(
    deniedRes.headers.get("location"),
    "/platforms/connections?platform=tiktok&manage=tiktok&oauth_error=access_denied",
  );

  const bizOkRes = await businessCallback.GET(
    makeReq("http://localhost:3030/api/tiktok/business/oauth/callback?auth_code=ac1&state=s2"),
  );
  assert.equal(
    bizOkRes.headers.get("location"),
    "/platforms/connections?platform=tiktok&manage=tiktok&business_connected=1",
  );

  const bizDeniedRes = await businessCallback.GET(
    makeReq("http://localhost:3030/api/tiktok/business/oauth/callback?error=access_denied"),
  );
  assert.equal(
    bizDeniedRes.headers.get("location"),
    "/platforms/connections?platform=tiktok&manage=tiktok&oauth_error=business_denied",
  );
});

test("Facebook settings client attaches Bearer JWT token alongside cookies", () => {
  const fbClient = readFileSync(
    new URL("../src/app/workspace/facebook/settings/facebook-settings-client.tsx", import.meta.url),
    "utf8",
  );
  assert.match(fbClient, /getToken\s*\(/);
  assert.match(fbClient, /Authorization:\s*`Bearer \$\{token\}`/);
});

test("paginateRows slices and clamps pages and getPageNumbers adds ellipsis for long ranges", () => {
  const rows = Array.from({ length: 25 }, (_, i) => i + 1);
  const page2 = paginateRows(rows, 2, 10);
  assert.deepEqual([...page2.items], [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  assert.equal(page2.currentPage, 2);
  assert.equal(page2.totalPages, 3);
  assert.equal(page2.start, 11);
  assert.equal(page2.end, 20);
  assert.equal(page2.total, 25);

  const clamped = paginateRows(rows.slice(0, 5), 4, 10);
  assert.equal(clamped.currentPage, 1);
  assert.equal(clamped.totalPages, 1);
  assert.deepEqual([...clamped.items], [1, 2, 3, 4, 5]);

  const empty = paginateRows([], 2, 10);
  assert.equal(empty.start, 0);
  assert.equal(empty.end, 0);
  assert.equal(empty.totalPages, 1);

  assert.deepEqual([...getPageNumbers(1, 5)], [1, 2, 3, 4, 5]);
  assert.deepEqual([...getPageNumbers(1, 10)], [1, 2, "ellipsis", 10]);
  assert.deepEqual([...getPageNumbers(5, 10)], [1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
  assert.deepEqual([...getPageNumbers(10, 10)], [1, "ellipsis", 9, 10]);
});
