// Local fixture audit: all API calls are answered here, including mutations.
// Run against a local frontend: node src/app/workspace/tiktok/tests/workspace.browser.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const base = process.env.TIKTOK_TEST_URL ?? "http://127.0.0.1:3030";
const out = "/tmp/tiktok-workspace-audit";
await mkdir(out, { recursive: true });
const account = {
  openId: "fixture-a",
  displayName: "Fixture TikTok",
  connectionType: "OAUTH",
  scopes: ["video.list", "video.publish"],
  followerCount: 123,
  videoCount: 2,
  connectedAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-30T00:00:00Z",
  lastSyncStatus: "SUCCESS",
};
const video = {
  id: "video-a",
  title: "Fixture video",
  create_time: 1796025600,
  view_count: 100,
  like_count: 10,
  comment_count: 2,
  share_count: 3,
  content_type: "VIDEO",
  account,
  share_url: "https://www.tiktok.com/@fixture/video/1",
};
const metric = {
  videos: 1,
  views: 100,
  likes: 10,
  comments: 2,
  shares: 3,
  interactions: 15,
  avgViews: 100,
  engagementRate: 15,
};
const org = {
  organization: { id: "org-a", name: "Fixture organization" },
  role: "ADMIN",
  members: [
    {
      userId: "user-a",
      username: "fixture",
      role: "ADMIN",
      systemRole: "admin",
      joinedAt: "2026-11-01T00:00:00Z",
    },
  ],
};
const requests = [];
const errors = [];
try {
  for (const locale of ["vi", "en"]) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    await context.addInitScript(
      ({ locale }) => {
        localStorage.setItem("martech100:access_token", "fixture-only");
        localStorage.setItem("app-locale", locale);
      },
      { locale },
    );
    await context.route("**/api/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname
        .replace(/^\/api\/v1\//, "")
        .replace(/^\/api\//, "");
      requests.push({ path, method: req.method(), query: url.search });
      let body = {};
      if (path === "users/me")
        body = {
          id: "user-a",
          username: "fixture",
          email: "fixture@example.invalid",
          role: "admin",
        };
      else if (path === "users") body = [{ id: "user-a", username: "fixture" }];
      else if (path === "organizations/me") body = [org];
      else if (path === "settings/preferences")
        body = { language: locale, theme: "dark" };
      else if (
        path === "notifications" ||
        path === "tiktok/posts" ||
        path === "organizations/invites/me"
      )
        body = [];
      else if (path === "tiktok/accounts")
        body = {
          configured: true,
          publicCrawl: { enabled: true },
          accounts: [account],
        };
      else if (path === "tiktok/accounts/fixture-a") body = account;
      else if (path === "tiktok/videos")
        body = { videos: [video], total: 1, hasMore: false };
      else if (path === "tiktok/marketing")
        body = {
          accounts: [account],
          videos: [
            {
              ...video,
              accountOpenId: account.openId,
              accountName: account.displayName,
            },
          ],
          accountStats: [{ openId: account.openId, followerCount: 123 }],
          warnings: [],
        };
      else if (path === "tiktok/growth")
        body = {
          range: { from: "2026-11-01", to: "2026-11-30" },
          previousRange: { from: "2026-10-02", to: "2026-10-31" },
          storage: { currentVideoRows: 1, previousVideoRows: 1 },
          accounts: [
            {
              ...account,
              current: metric,
              previous: metric,
              change: metric,
              timeline: [{ ...metric, date: "2026-11-30" }],
            },
          ],
        };
      else if (path.endsWith("/comments/status"))
        body = {
          configured: true,
          authorized: true,
          publicReader: {
            enabled: true,
            source: "fixture",
            maxCommentsPerVideo: 100,
          },
        };
      else if (path.endsWith("/comments"))
        body = {
          comments: [
            {
              commentId: "comment-a",
              text: "Fixture comment",
              parentCommentId: null,
              displayName: "Viewer",
              createdAt: "2026-11-30T00:00:00Z",
            },
          ],
          storedCount: 1,
          hasMore: false,
        };
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (
        msg.type() === "error" &&
        /MISSING_MESSAGE|INVALID_MESSAGE/.test(msg.text())
      )
        errors.push(msg.text());
    });
    await page.goto(
      `${base}/workspace/tiktok/reports?channel=fixture-a&period=30&metric=comments`,
      { waitUntil: "networkidle" },
    );
    await page
      .getByRole("heading", {
        level: 1,
        name: locale === "vi" ? "Báo cáo TikTok" : "TikTok reports",
      })
      .waitFor();
    assert.ok(
      (await page.locator("main").innerText()).includes("Fixture video"),
    );
    assert.equal(
      requests.filter((r) => r.path.startsWith("facebook/")).length,
      0,
    );
    const downloaded = page.waitForEvent("download");
    await page
      .getByRole("button", {
        name: locale === "vi" ? "Xuất Excel" : "Export Excel",
        exact: true,
      })
      .click();
    const workbook = await downloaded;
    assert.ok(workbook.suggestedFilename().endsWith(".xlsx"));
    await workbook.saveAs(`${out}/report-${locale}.xlsx`);
    await page.screenshot({
      path: `${out}/reports-${locale}.png`,
      fullPage: true,
    });
    await page.goto(
      `${base}/workspace/tiktok/videos?channel=fixture-a&type=video&period=30&sort=engagement&view=list`,
      { waitUntil: "networkidle" },
    );
    await page
      .getByRole("heading", { name: "Fixture video", exact: true })
      .waitFor();
    assert.ok(
      requests.some(
        (r) =>
          r.path === "tiktok/videos" &&
          r.query.includes("sort=engagement") &&
          r.query.includes("account=fixture-a"),
      ),
    );
    await page
      .getByRole("link", {
        name: locale === "vi" ? "Đi tới bình luận" : "Go to comments",
        exact: true,
      })
      .click();
    await page.getByText("Fixture comment", { exact: true }).waitFor();
    assert.ok(page.url().includes("video=video-a"));
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("Fixture comment", { exact: true }).waitFor();
    await page
      .getByRole("button", {
        name: locale === "vi" ? "Trả lời" : "Reply",
        exact: true,
      })
      .first()
      .click();
    await page
      .getByRole("textbox", {
        name:
          locale === "vi"
            ? "Trả lời bình luận của Viewer"
            : "Reply to Viewer's comment",
      })
      .fill("Fixture reply");
    await page
      .getByRole("button", {
        name: locale === "vi" ? "Gửi phản hồi" : "Send reply",
        exact: true,
      })
      .click();
    await page
      .getByText(
        locale === "vi"
          ? "Đã trả lời bình luận trên TikTok và lưu phản hồi vào database."
          : "Replied to the comment on TikTok and saved the reply to the database.",
        { exact: true },
      )
      .waitFor();
    assert.ok(
      requests.some(
        (r) => r.method === "POST" && r.path.endsWith("/comment-a/replies"),
      ),
    );
    await page.screenshot({
      path: `${out}/comments-${locale}.png`,
      fullPage: true,
    });
    await page.goto(`${base}/workspace/tiktok/accounts?tab=organization`, {
      waitUntil: "networkidle",
    });
    await page
      .getByRole("heading", { name: "Fixture organization", exact: true })
      .waitFor();
    await page
      .getByRole("tab", {
        name: locale === "vi" ? "Danh sách kênh" : "Channels",
        exact: true,
      })
      .click();
    await page
      .getByRole("heading", { name: "Fixture TikTok", exact: true })
      .waitFor();
    await page
      .getByText(locale === "vi" ? "Quản trị (OAuth)" : "Managed (OAuth)", {
        exact: true,
      })
      .waitFor();
    await page.goto(
      `${base}/workspace/tiktok/growth?period=custom&from=2026-11-01&to=2026-11-30&metric=views`,
      { waitUntil: "networkidle" },
    );
    await page.getByRole("heading", { level: 1 }).waitFor();
    assert.ok(
      requests.some(
        (r) =>
          r.path === "tiktok/growth" &&
          r.query.includes("from=2026-11-01") &&
          r.query.includes("to=2026-11-30"),
      ),
    );
    await page.goto(`${base}/workspace/tiktok/posts`, {
      waitUntil: "networkidle",
    });
    await page
      .locator("input[type=file]")
      .first()
      .setInputFiles({
        name: "bad.mp4",
        mimeType: "video/mp4",
        buffer: Buffer.alloc(0),
      });
    await page
      .getByRole("alert")
      .filter({ hasText: locale === "vi" ? "Chọn video MP4" : "Choose an MP4" })
      .waitFor();
    for (const route of [
      "reports",
      "videos?view=list",
      "comments?channel=fixture-a&video=video-a",
      "posts",
      "accounts",
      "growth",
    ]) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${base}/workspace/tiktok/${route}`, {
        waitUntil: "networkidle",
      });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth + 1,
      );
      assert.equal(overflow, false, `mobile overflow on ${route} (${locale})`);
      await page.screenshot({
        path: `${out}/${route.split("?")[0]}-mobile-${locale}.png`,
        fullPage: true,
      });
    }
    await context.close();
  }
  assert.deepEqual([...new Set(errors.map((e) => e.split("\n")[0]))], []);
  console.log(
    JSON.stringify(
      {
        result: "PASS",
        locales: ["vi", "en"],
        widths: [1440, 390],
        errors,
        screenshots: out,
        requests: requests.length,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
