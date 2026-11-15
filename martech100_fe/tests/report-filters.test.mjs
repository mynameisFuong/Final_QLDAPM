import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Use the project's existing compiler so these tests need no extra test runner.
const source = await readFile(new URL("../src/app/workspace/tiktok/reports/report-filters.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { changePlatform, createReportCsv, DEFAULT_FILTERS, filterReportContent, summarizeContent } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

function video(id, overrides = {}) {
  return {
    id, platform: "TikTok", accountId: "a", channel: "Cửa hàng Đỏ",
    title: "Sản phẩm mới", publishedAt: "2026-10-01T10:00:00Z",
    views: 1_000, likes: 70, comments: 20, shares: 10,
    interactions: 100, engagementRate: 10, durationSeconds: 20, syncStatus: "SUCCESS", ...overrides,
  };
}

const ids = (rows) => rows.map((row) => row.id);
const filter = (rows, overrides) => filterReportContent(rows, { ...DEFAULT_FILTERS, ...overrides });

test("filters by platform and account ID even when accounts have the same display name", () => {
  const rows = [video("a"), video("b", { accountId: "b" }), video("fb", { platform: "Facebook", views: undefined, engagementRate: undefined })];
  assert.deepEqual(ids(filter(rows, { platform: "TikTok", accountId: "b" })), ["b"]);
  assert.deepEqual(ids(filter(rows, { platform: "Facebook" })), ["fb"]);
  assert.equal(filter(rows, {}).length, 3);
});

test("view ranges have exact boundaries and exclude unknown views rather than treating them as zero", () => {
  const rows = [
    video("zero", { views: 0 }), video("999", { views: 999 }), video("1k"),
    video("9999", { views: 9_999 }), video("10k", { views: 10_000 }),
    video("1m", { views: 1_000_000 }), video("unknown", { views: undefined }),
  ];
  assert.deepEqual(new Set(ids(filter(rows, { platform: "TikTok", viewRange: "under1k" }))), new Set(["zero", "999"]));
  assert.deepEqual(new Set(ids(filter(rows, { platform: "TikTok", viewRange: "1k-10k" }))), new Set(["1k", "9999"]));
  assert.deepEqual(ids(filter(rows, { platform: "TikTok", viewRange: "over1m" })), ["1m"]);
});

test("combines account, view, interaction, ER and accent-insensitive hashtag filters", () => {
  const rows = [
    video("match", { searchText: "Ưu đãi #khuyếnmãi", views: 5_000, engagementRate: 5 }),
    video("other-account", { accountId: "b", searchText: "#khuyếnmãi" }),
    video("low-er", { searchText: "#khuyếnmãi", engagementRate: 4.9 }),
    video("low-interactions", { searchText: "#khuyếnmãi", interactions: 99 }),
    video("other-hashtag", { searchText: "#sanpham" }),
  ];
  assert.deepEqual(ids(filter(rows, {
    platform: "TikTok", accountId: "a", viewRange: "1k-10k", minInteractions: "100", minEngagement: "5", search: "  #KHUYENMAI  ",
  })), ["match"]);
  assert.equal(filter(rows, { search: "cua hang do" }).length, rows.length);
});

test("zero ER is valid but videos without an ER cannot pass an explicit ER filter", () => {
  const rows = [video("zero", { engagementRate: 0 }), video("unknown", { engagementRate: undefined })];
  assert.deepEqual(ids(filter(rows, { platform: "TikTok", minEngagement: "0" })), ["zero"]);
  assert.equal(filter(rows, { platform: "TikTok" }).length, 2);
});

test("filters by minimum comments and shares", () => {
  const rows = [
    video("match", { comments: 10, shares: 5 }),
    video("few-comments", { comments: 9, shares: 5 }),
    video("few-shares", { comments: 10, shares: 4 }),
  ];
  assert.deepEqual(ids(filter(rows, { minComments: "10", minShares: "5" })), ["match"]);
});

test("duration ranges use exact boundaries and exclude unknown durations", () => {
  const rows = [
    video("14", { durationSeconds: 14 }), video("15", { durationSeconds: 15 }),
    video("29", { durationSeconds: 29 }), video("30", { durationSeconds: 30 }),
    video("59", { durationSeconds: 59 }), video("60", { durationSeconds: 60 }),
    video("unknown", { durationSeconds: undefined }),
  ];
  assert.deepEqual(new Set(ids(filter(rows, { platform: "TikTok", durationRange: "under15" }))), new Set(["14"]));
  assert.deepEqual(new Set(ids(filter(rows, { platform: "TikTok", durationRange: "15-30" }))), new Set(["15", "29"]));
  assert.deepEqual(new Set(ids(filter(rows, { platform: "TikTok", durationRange: "30-60" }))), new Set(["30", "59"]));
  assert.deepEqual(ids(filter(rows, { platform: "TikTok", durationRange: "over60" })), ["60"]);
});

test("filters TikTok content by sync status and clear quick-filter semantics", () => {
  const rows = [
    video("success"),
    video("partial", { syncStatus: "PARTIAL", comments: 0, shares: 0, interactions: 0 }),
    video("failed", { syncStatus: "FAILED", comments: 2, shares: 0 }),
  ];
  assert.deepEqual(ids(filter(rows, { platform: "TikTok", syncStatus: "PARTIAL" })), ["partial"]);
  assert.deepEqual(new Set(ids(filter(rows, { platform: "TikTok", quickFilter: "syncAttention" }))), new Set(["failed", "partial"]));
  assert.deepEqual(ids(filter(rows, { quickFilter: "noInteractions" })), ["partial"]);
  assert.deepEqual(new Set(ids(filter(rows, { quickFilter: "discussed" }))), new Set(["failed", "success"]));
  assert.deepEqual(ids(filter(rows, { quickFilter: "shared" })), ["success"]);
});

test("sorting ranks unknown values last and does not mutate input", () => {
  const rows = [video("unknown", { views: undefined }), video("small"), video("large", { views: 10_000, publishedAt: "2026-10-04T00:00:00Z" })];
  assert.deepEqual(ids(filter(rows, { platform: "TikTok", sort: "views" })), ["large", "small", "unknown"]);
  assert.equal(filter(rows, { sort: "recent" })[0].id, "large");
  assert.deepEqual(ids(rows), ["unknown", "small", "large"]);
  assert.deepEqual(filter(rows, { search: "does not exist" }), []);
});

test("changing platform clears TikTok-only constraints and keeps shared filters", () => {
  const next = changePlatform({ ...DEFAULT_FILTERS, platform: "TikTok", accountId: "a", viewRange: "1k-10k", minEngagement: "5", minInteractions: "100", search: "sale", sort: "engagement" }, "Facebook");
  assert.deepEqual(next, { ...DEFAULT_FILTERS, platform: "Facebook", search: "sale", minInteractions: "100" });
});

test("summary uses every matching result and computes weighted ER", () => {
  const rows = [
    video("small", { views: 100, interactions: 10, likes: 10, comments: 0, shares: 0 }),
    video("large", { views: 900, interactions: 9, likes: 9, comments: 0, shares: 0 }),
  ];
  const summary = summarizeContent(filter(rows, { platform: "TikTok" }));
  assert.equal(summary.views, 1_000);
  assert.equal(summary.interactions, 19);
  assert.equal(summary.engagementRate, 1.9);
  assert.equal(summarizeContent([]).engagementRate, null);
});

test("CSV exports all filtered rows beyond the top ten, in selected order, with valid escaping", () => {
  const rows = Array.from({ length: 12 }, (_, index) => video(String(index), { views: index * 1_000 }));
  rows.push(video("excluded", { accountId: "b" }));
  const matching = filter(rows, { platform: "TikTok", accountId: "a", sort: "views" });
  const csv = createReportCsv(matching);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.equal(csv.split("\r\n").length, 13);
  assert.equal(matching[0].id, "11");
  assert.equal(matching.at(-1).id, "0");
  const escaped = createReportCsv([video("quote", { title: 'Sale, "đặc biệt"', channel: "=1+1" })]);
  assert.ok(escaped.includes('"Sale, ""đặc biệt"""'));
  assert.ok(escaped.includes('"\'=1+1"'));
});
