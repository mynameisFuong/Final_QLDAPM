// All APIs, including mutations, are mocked. No production credentials are used.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
const base = process.env.TIKTOK_TEST_URL ?? "http://127.0.0.1:3030";
const out = "/tmp/martech-fixed-qa";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const a = {
  openId: "qa-a",
  displayName: "QA Channel A",
  connectionType: "OAUTH",
  scopes: ["video.list", "video.publish"],
  followerCount: 20,
  videoCount: 25,
  connectedAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-30T00:00:00Z",
};
const b = { ...a, openId: "qa-b", displayName: "QA Channel B" };
const vid = (id, account) => ({
  id,
  title: "QA " + id,
  account,
  create_time: Math.floor(Date.now() / 1000) - 86400,
  view_count: 100,
  like_count: 5,
  comment_count: 2,
  share_count: 3,
  share_url: "https://www.tiktok.com/@qa/video/1",
  content_type: "VIDEO",
});
const yt = {
  id: "yt-a",
  title: "QA YouTube",
  managementStatus: "CONNECTED",
  subscribers: "20",
  videoCount: "2",
  storedVideoCount: 2,
};
const ytDirectory = Array.from({ length: 51 }, (_, i) =>
  i === 0
    ? yt
    : {
        ...yt,
        id: `yt-${i}`,
        title: i === 50 ? "Last channel" : `YouTube ${i}`,
      },
);
const yv = {
  id: "yv-a",
  title: "QA YouTube video",
  channelId: "yt-a",
  channelTitle: "QA YouTube",
  contentType: "VIDEO",
  publishedAt: new Date().toISOString(),
  views: "100",
  likes: "5",
  comments: "2",
};
const requests = [],
  errors = [],
  results = [];
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await context.addInitScript(() => {
    localStorage.setItem("martech100:access_token", "fixture-only");
    localStorage.setItem("app-locale", "en");
    localStorage.setItem("theme-mode", "dark");
  });
  let releaseMore;
  const heldMore = new Promise((resolve) => {
    releaseMore = resolve;
  });
  await context.route("**/api/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      p = url.pathname.replace(/^\/api\/v1\//, "").replace(/^\/api\//, "");
    requests.push({ path: p, query: url.search, method: req.method() });
    let body = {},
      status = 200;
    if (p === "users/me")
      body = {
        id: "qa-user",
        username: "qa-user",
        role: "admin",
        email: "qa@example.invalid",
      };
    else if (p === "settings/preferences")
      body = { language: "en", theme: "dark" };
    else if (
      [
        "organizations/me",
        "users",
        "notifications",
        "organizations/invites/me",
      ].includes(p)
    )
      body = [];
    else if (p === "tiktok/posts")
      body = [
        {
          id: "failed-job",
          account: { openId: a.openId, displayName: a.displayName },
          status: "FAILED",
          title: "Original failed caption",
          failReason: "QA provider failure",
          bytesUploaded: 100,
          fileSize: 100,
          chunkSize: 100,
          totalChunks: 1,
          fileName: "QA-failed.mp4",
          createdAt: "2026-11-30T00:00:00Z",
        },
      ];
    else if (p.endsWith("/posting/creator-info"))
      body = {
        creator_username: "qa",
        creator_nickname: "QA",
        privacy_level_options: ["SELF_ONLY"],
        comment_disabled: false,
        duet_disabled: false,
        stitch_disabled: false,
        max_video_post_duration_sec: 60,
      };
    else if (p === "tiktok/accounts")
      body = {
        configured: true,
        accounts: [a, b],
        publicCrawl: { enabled: true },
      };
    else if (p === "tiktok/videos") {
      const ch = url.searchParams.get("account"),
        more = url.searchParams.has("cursor");
      if (more) await heldMore;
      body = {
        videos: [
          vid(
            more ? "stale-a1" : ch === "qa-b" ? "fresh-b0" : "initial-a0",
            ch === "qa-b" ? b : a,
          ),
        ],
        total: 25,
        hasMore: !more && ch !== "qa-b",
        cursor: !more && ch !== "qa-b" ? 24 : undefined,
      };
    } else if (p === "tiktok/marketing")
      body = {
        accounts: [a, b],
        videos: [
          {
            ...vid("report-a", a),
            accountOpenId: a.openId,
            accountName: a.displayName,
          },
        ],
        accountStats: [{ openId: a.openId, followerCount: 20, growth: null }],
        warnings: [],
      };
    else if (p === "tiktok/sync")
      body = {
        job: {
          id: "qa-job",
          status: "partial",
          total: 2,
          completed: 2,
          succeeded: 1,
          failed: [{ openId: a.openId, displayName: a.displayName }],
        },
      };
    else if (p.endsWith("/comments/status"))
      body = {
        authorized: true,
        configured: true,
        publicReader: {
          enabled: true,
          source: "fixture",
          maxCommentsPerVideo: 100,
        },
      };
    else if (p.endsWith("/comments"))
      body = { comments: [], storedCount: 0, hasMore: false };
    else if (p === "youtube/channels") {
      const first = url.searchParams.get("page") !== "2";
      body = {
        channels: first ? ytDirectory.slice(0, 50) : ytDirectory.slice(50),
        page: first ? 1 : 2,
        total: 51,
        hasMore: first,
      };
    } else if (p === "youtube/connections") {
      const first = url.searchParams.get("page") !== "2";
      const targets = ytDirectory
        .slice(0, 21)
        .map((ch) => ({
          channelId: ch.id,
          title: ch.title,
          thumbnail: null,
          handle: null,
        }));
      body = {
        connections: first ? targets.slice(0, 20) : targets.slice(20),
        total: 21,
        hasMore: first,
      };
    } else if (p === "youtube/analytics")
      body = {
        status: "ready",
        days: 30,
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        rows: [{ day: "2026-11-30", views: 100 }],
        totals: {
          views: 100,
          likes: 5,
          dislikes: 1,
          comments: 2,
          shares: 3,
          estimatedMinutesWatched: 60,
          subscribersGained: 4,
          subscribersLost: 1,
        },
      };
    else if (p === "youtube/videos")
      body = { videos: [yv], total: 1, hasMore: false };
    else if (p === "youtube/growth")
      body = {
        range: { from: "2026-11-01", to: "2026-11-30" },
        previousRange: { from: "2026-10-02", to: "2026-10-31" },
        accounts: [],
      };
    else if (p.endsWith("/videos")) body = { videos: [yv], hasMore: false };
    else if (req.method() === "POST" && p.startsWith("youtube/")) {
      status = 500;
      body = { message: "QA forced sync failure" };
    }
    await route
      .fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      })
      .catch(() => {});
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      /MISSING_MESSAGE|INVALID_MESSAGE/.test(msg.text())
    )
      errors.push(msg.text().split("\n")[0]);
  });
  await page.goto(`${base}/workspace/tiktok/comments?channel=qa-a`, {
    waitUntil: "networkidle",
  });
  await page.getByText("QA initial-a0", { exact: true }).waitFor();
  const moreStarted = page.waitForRequest(
    (req) =>
      req.url().includes("tiktok/videos?") && req.url().includes("cursor="),
  );
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await moreStarted;
  await page
    .getByRole("combobox", { name: "Channel", exact: true })
    .selectOption("qa-b");
  await page.getByText("QA fresh-b0", { exact: true }).waitFor();
  releaseMore();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.getByText("QA stale-a1", { exact: true }).count(), 0);
  await page.screenshot({
    path: out + "/comments-no-stale-results.png",
    fullPage: true,
  });
  results.push("Old pagination result is discarded after channel switch");
  await page.goto(`${base}/workspace/tiktok/reports`, {
    waitUntil: "networkidle",
  });
  await page.getByText("QA report-a", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Sync", exact: true }).click();
  await page.waitForLoadState("networkidle");
  await page
    .locator("main")
    .getByRole("alert")
    .filter({ hasText: "1 accounts could not be synced." })
    .waitFor();
  results.push("Partial sync warning survives report refresh");
  await page.goto(`${base}/workspace/tiktok/posts`, {
    waitUntil: "networkidle",
  });
  const writesBefore = requests.filter((r) => r.method === "POST").length;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "QA Channel A", exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByRole("checkbox", { name: "QA Channel A", exact: true })
      .isChecked(),
    true,
  );
  assert.equal(
    await page
      .getByRole("checkbox", { name: "QA Channel B", exact: true })
      .isChecked(),
    false,
  );
  assert.equal(
    await page.locator("textarea").inputValue(),
    "Original failed caption",
  );
  assert.equal(
    await page.getByRole("checkbox", { name: /I have previewed/ }).isChecked(),
    false,
  );
  assert.equal(
    requests.filter((r) => r.method === "POST").length,
    writesBefore,
  );
  await page.getByRole("checkbox", { name: /I have previewed/ }).check();
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "bad.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.alloc(0),
    });
  assert.equal(
    await page.getByRole("checkbox", { name: /I have previewed/ }).isChecked(),
    false,
  );
  results.push(
    "Failed-job Retry restores only its account and caption, requires renewed consent, sends no post",
  );
  await page.screenshot({ path: out + "/tiktok-retry.png", fullPage: true });
  await page.goto(`${base}/workspace/youtube/videos`, {
    waitUntil: "networkidle",
  });
  await page
    .getByRole("option", { name: "Last channel", exact: true })
    .waitFor({ state: "attached" });
  assert.ok(
    requests.some(
      (r) => r.path === "youtube/channels" && r.query === "?page=2",
    ),
  );
  assert.ok(
    (await page.locator("select option").allTextContents()).includes(
      "Last 7 days",
    ),
  );
  results.push("YouTube picker loads channel 51 and translated period options");
  await page.goto(`${base}/workspace/youtube/upload`, {
    waitUntil: "networkidle",
  });
  await page.getByText("YouTube 20", { exact: true }).first().waitFor();
  assert.ok(
    requests.some(
      (r) => r.path === "youtube/connections" && r.query === "?page=2",
    ),
  );
  results.push("OAuth upload target 21 is available");
  await page.goto(`${base}/workspace/youtube?channel=yt-a`, {
    waitUntil: "networkidle",
  });
  await page.getByRole("button", { name: "Sync", exact: true }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "Sync incomplete:" })
    .waitFor();
  assert.equal(
    (await page.locator("main").innerText()).includes(
      "Videos and available Analytics have been synced.",
    ),
    false,
  );
  assert.equal(await page.getByText("Dislikes", { exact: true }).count(), 2);
  assert.ok((await page.locator("main").innerText()).includes("Last 7 days"));
  assert.equal(
    (await page.locator("main").innerText()).includes("Kênh"),
    false,
  );
  results.push(
    "Failed YouTube sync is reported, Dislikes KPI and English report labels are present",
  );
  await page.screenshot({
    path: out + "/youtube-failed-sync.png",
    fullPage: true,
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of [
      "tiktok/comments",
      "tiktok/posts",
      "youtube?channel=yt-a",
      "youtube/videos",
    ]) {
      await page.goto(`${base}/workspace/${route}`, {
        waitUntil: "networkidle",
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 1,
        ),
        false,
        `overflow ${route} ${width}`,
      );
    }
  }
  assert.deepEqual(errors, []);
  await writeFile(
    out + "/results.json",
    JSON.stringify({ result: "PASS", results, errors }, null, 2),
  );
  console.log(
    JSON.stringify(
      { result: "PASS", results, errors, screenshots: out },
      null,
      2,
    ),
  );
  await context.close();
} finally {
  await browser.close();
}
