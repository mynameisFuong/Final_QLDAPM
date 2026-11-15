import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function transpile(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

const filtersCode = await transpile("../src/app/workspace/tiktok/reports/report-filters.ts");
const filtersUrl = `data:text/javascript;base64,${Buffer.from(filtersCode).toString("base64")}`;
const reportCode = (await transpile("../src/app/workspace/tiktok/reports/marketing-excel-report.ts"))
  .replace('"./report-filters"', JSON.stringify(filtersUrl));
const { buildMarketingWorkbook } = await import(
  `data:text/javascript;base64,${Buffer.from(reportCode).toString("base64")}`
);

const owner = { id: "admin-1", username: "mci_admin_01", email: "admin@mci.test" };

function input(overrides = {}) {
  return {
    organization: {
      organization: { id: "org-1", name: "MCI" },
      members: [{
        userId: owner.id, username: owner.username, email: owner.email,
        role: "MEMBER", systemRole: "admin", joinedAt: "2026-10-01T00:00:00Z",
      }],
    },
    currentUser: { username: "superadmin", role: "superadmin" },
    selectedAdminLabel: "Tất cả admin trong tổ chức",
    range: { from: "2026-10-01", to: "2026-10-08" },
    filters: {
      platform: "TikTok", accountId: "all", viewRange: "all",
      minInteractions: "", minComments: "", minShares: "", minEngagement: "",
      durationRange: "all", syncStatus: "all", quickFilter: "all",
      search: "", sort: "interactions",
    },
    summary: {
      views: 1000, followers: 100, followerGrowth: 5, accountCount: 1,
      interactions: 120, engagementRate: 12, inboxCount: null, unreadInbox: 0,
      likes: 80, comments: 30, shares: 10, tiktokVideoCount: 1,
      facebookPostCount: 0, publishedContent: 1,
    },
    content: [{
      id: "v1", platform: "TikTok", accountId: "account-1", channel: "MCI TikTok",
      title: "Video mẫu", publishedAt: "2026-10-05T00:00:00Z", views: 1000,
      likes: 80, comments: 30, shares: 10, interactions: 120, engagementRate: 12,
      admin: owner,
    }],
    accounts: [{
      openId: "account-1", displayName: "MCI TikTok", scopes: ["video.list"], admin: owner,
    }],
    accountStats: [{
      openId: "account-1", accountName: "MCI TikTok", admin: owner,
      followerCount: 100, followingCount: 20, likesCount: 1000, videoCount: 10,
      growth: { change: 5 },
    }],
    warnings: [],
    exportedAt: new Date("2026-10-08T01:00:00Z"),
    ...overrides,
  };
}

test("builds the richer organization workbook with six reader-facing sheets", () => {
  const sheets = buildMarketingWorkbook(input());
  assert.deepEqual(sheets.map((sheet) => sheet.name), [
    "Tổng quan", "Theo Admin", "Tài khoản TikTok", "Nội dung", "Thành viên tổ chức", "Cảnh báo",
  ]);
  const overview = sheets[0].rows;
  assert.equal(overview.find((row) => row["Hạng mục"] === "Tổ chức")["Giá trị"], "MCI");
  assert.equal(overview.find((row) => row["Hạng mục"] === "Phạm vi admin")["Giá trị"], "Tất cả admin trong tổ chức");
  assert.equal(sheets[3].rows[0]["Admin"], "mci_admin_01");
});

test("aggregates filtered TikTok performance by owner and preserves unavailable growth", () => {
  const noGrowth = input({
    accountStats: [{
      openId: "account-1", accountName: "MCI TikTok", admin: owner,
      followerCount: 100, followingCount: 20, likesCount: 1000, videoCount: 10, growth: null,
    }],
  });
  const row = buildMarketingWorkbook(noGrowth)[1].rows[0];
  assert.equal(row["Admin"], "mci_admin_01");
  assert.equal(row["Số tài khoản TikTok"], 1);
  assert.equal(row["Tổng tương tác"], 120);
  assert.equal(row["ER (%)"], 12);
  assert.equal(row["Tăng trưởng follower"], "Chưa đủ dữ liệu");
});
