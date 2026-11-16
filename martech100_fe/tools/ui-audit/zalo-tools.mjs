import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import { chromium } from "playwright";
import ts from "typescript";

// Synthetic fixtures only. Every browser API request is intercepted, so this
// regression suite cannot send messages or modify a real Zalo account.
const base = process.env.AUDIT_BASE_URL ?? "http://localhost:3030";
for (const file of [".env.local", ".env"]) {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
assert(
  process.env.AUTH_SECRET,
  "AUTH_SECRET is required for a local test session",
);
const code = ts.transpileModule(
  fs.readFileSync("src/lib/zalo-tool-routes.ts", "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } },
).outputText;
const exports = {};
new Function("exports", code)(exports);
const { isZaloToolRoute } = exports;
const conversationId = "11111111-1111-4111-8111-111111111111";
const accountId = "22222222-2222-4222-8222-222222222222";
const messageId = "33333333-3333-4333-8333-333333333333";
const searchTargetId = "44444444-4444-4444-8444-444444444444";
const requestUuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
assert(
  isZaloToolRoute("POST", `conversations/${conversationId}/polls/123/votes`),
);
assert(isZaloToolRoute("PATCH", `groups/${conversationId}/name`));
for (const input of [
  "../auth/login",
  "search/../auth",
  `groups/${conversationId}/avatar/extra`,
  "https://example.org",
  `conversations/${conversationId}/polls/0/votes`,
]) {
  assert(!isZaloToolRoute("POST", input), input);
}
assert(!isZaloToolRoute("DELETE", `groups/${conversationId}`));

const caps = {
  features: {
    voice: { supported: true },
    groupManagement: { supported: true },
  },
  phaseA: {},
  phaseC1: {
    preferences: { supported: true },
    nativeMutePin: { supported: true },
  },
  phaseC2: { polls: { supported: true }, reminders: { supported: true } },
};
const message = {
  id: "provider-1",
  messageId,
  message: "Tin nhắn kiểm thử",
  messageType: "webchat",
  attachment: null,
  sentAt: new Date().toISOString(),
  undoneAt: null,
  from: { id: "9001", name: "Bạn kiểm thử" },
  senderId: "9001",
  isFromSelf: false,
  reactions: [],
  canQuote: true,
};
const conversation = {
  conversationId,
  threadId: "123456",
  threadType: "GROUP",
  name: "Nhóm kiểm thử",
  avatarUrl: null,
  lastMessage: message.message,
  lastMessageAt: message.sentAt,
  needsReply: true,
  unreadCount: 0,
  pinnedAt: null,
  messageCount: 1,
  account: {
    accountId,
    name: "Nick kiểm thử",
    avatarUrl: null,
    status: "connected",
    connected: true,
  },
  tags: [],
  messages: [message],
};
let verified = true;
const group = () => ({
  conversationId,
  sourceAccountId: accountId,
  groupId: "123456",
  name: "Nhóm kiểm thử",
  creatorId: "9000",
  completeness: "COMPLETE",
  permissions: { role: "OWNER", verified, canManage: true },
  members: [
    { userId: "9000", displayName: "Chủ nhóm", role: "OWNER" },
    { userId: "9001", displayName: "Bạn kiểm thử", role: "MEMBER" },
  ],
});
const poll = {
  pollId: "123",
  question: "Bình chọn kiểm thử",
  creatorId: "9000",
  closed: false,
  expiresAt: null,
  allowMultiChoices: true,
  allowAddNewOption: true,
  resultsVisible: true,
  lookupPage: 1,
  options: [
    { optionId: 1, content: "Lựa chọn A", voted: false, votes: 0 },
    { optionId: 2, content: "Lựa chọn B", voted: false, votes: 0 },
  ],
};
const reminder = {
  reminderId: "reminder-1",
  creatorId: "9000",
  title: "Nhắc hẹn kiểm thử",
  startsAt: new Date(Date.now() + 86_400_000).toISOString(),
  repeat: 0,
  lookupPage: 1,
};
const user = {
  id: "test-user",
  username: "test",
  name: "Kiểm thử",
  role: "user",
};
const now = Math.floor(Date.now() / 1000);
const payload = Buffer.from(
  JSON.stringify({
    sub: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    iat: now,
    exp: now + 3600,
  }),
).toString("base64url");
const token = `${payload}.${createHmac("sha256", process.env.AUTH_SECRET).update(payload).digest("base64url")}`;
const browser = await chromium.launch({ headless: true });
const results = [];
try {
  const anonymous = await browser.newContext();
  assert.equal(
    (
      await anonymous.request.get(`${base}/api/zalo/inbox/tools/search?q=test`)
    ).status(),
    401,
    "Tools route requires a verified session even when bypassing Proxy",
  );
  await anonymous.close();
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    });
    await context.addCookies(
      ["session_token", "backend_access_token"].map((name) => ({
        name,
        value: name === "session_token" ? token : "synthetic-test-token",
        url: base,
        httpOnly: true,
        sameSite: "Lax",
      })),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    const errors = [];
    let pollDenied = false;
    let pollReads = 0;
    const searchRequests = [];
    let contextReads = 0;
    const mutations = [];
    let rejectRename = true;
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        !message.text().startsWith("Failed to load resource:")
      )
        errors.push(message.text());
    });
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const endpoint = url.pathname;
      let value = {};
      let status = 200;
      if (!["GET", "HEAD"].includes(request.method())) {
        let body;
        if (
          request.headers()["content-type"]?.startsWith("multipart/form-data;")
        ) {
          const form = await new Request("http://test.local", {
            method: "POST",
            headers: { "Content-Type": request.headers()["content-type"] },
            body: request.postDataBuffer(),
          }).formData();
          body = Object.fromEntries(
            Array.from(form.entries()).map(([name, value]) => [
              name,
              typeof value === "string"
                ? value
                : { name: value.name, type: value.type, size: value.size },
            ]),
          );
        } else body = request.postDataJSON();
        mutations.push({ endpoint, method: request.method(), body });
        if (endpoint.includes("/tools/")) {
          assert(requestUuid.test(body.requestId));
          if (endpoint.endsWith("/name") && rejectRename) {
            status = 503;
            value = { error: "Chưa xác nhận kiểm thử" };
            rejectRename = false;
          } else
            value = {
              confirmed: true,
              conversationId,
              sourceAccountId: accountId,
              action: "TEST",
              sent: true,
            };
        }
      } else if (endpoint === "/api/auth/me") value = { user };
      else if (endpoint === "/api/settings/preferences")
        value = {
          language: "vi",
          theme: "dark",
          timezone: "Asia/Ho_Chi_Minh",
          notifyTokenExpiry: true,
        };
      else if (endpoint === "/api/organizations") value = [];
      else if (endpoint.endsWith("/capabilities")) value = caps;
      else if (endpoint === "/api/zalo/inbox/accounts")
        value = {
          accounts: [
            { accountId, connected: true, displayName: "Nick kiểm thử" },
          ],
        };
      else if (endpoint === "/api/zalo/inbox")
        value = { conversations: [conversation] };
      else if (endpoint.endsWith(`/accounts/${accountId}`))
        value = { accountId, externalUserId: "9000", connected: true };
      else if (endpoint === `/api/zalo/inbox/conversations/${conversationId}`)
        value = conversation;
      else if (
        endpoint.endsWith("/members") ||
        endpoint.endsWith(`/groups/${conversationId}`)
      )
        value = group();
      else if (endpoint.endsWith("/polls")) {
        pollReads++;
        status = pollDenied ? 403 : 200;
        value = pollDenied
          ? {
              code: "GROUP_MEMBERSHIP_REQUIRED",
              error: "Yêu cầu tới backend thất bại.",
            }
          : { items: [poll], pagination: { hasMore: true } };
      } else if (endpoint.endsWith("/reminders"))
        value = {
          items: [
            reminder,
            {
              ...reminder,
              reminderId: "peer-reminder",
              creatorId: "9001",
              title: "Nhắc hẹn của thành viên",
            },
          ],
          pagination: { hasMore: false },
        };
      else if (endpoint.endsWith("/preferences"))
        value = {
          conversationId,
          muted: false,
          pinned: false,
          unread: false,
          muteUntil: null,
        };
      else if (endpoint.endsWith("/shared")) value = { sourceAccountId: accountId, images: [], videos: [], files: [], pagination: { hasMore: false, nextCursor: null } };
      else if (endpoint.endsWith(`/messages/${searchTargetId}/context`)) {
        contextReads++;
        value = {
          conversationId,
          sourceAccountId: accountId,
          messages: [
            {
              ...message,
              messageId: searchTargetId,
              id: "provider-older",
              message: "Kết quả từ máy chủ",
              sentAt: "2024-01-02T07:00:00.000Z",
            },
          ],
        };
      } else if (endpoint.endsWith(`/conversations/${conversationId}/search`)) {
        searchRequests.push(Object.fromEntries(url.searchParams));
        value = {
          conversationId,
          messages: [
            {
              messageId: searchTargetId,
              body: "Kết quả từ máy chủ",
              sentAt: "2024-01-02T07:00:00.000Z",
              senderId: "9001",
              senderName: "Bạn kiểm thử",
            },
          ],
          pagination: {
            nextCursor: url.searchParams.has("cursor") ? null : "next-page",
          },
        };
      } else if (endpoint.endsWith("/tools/search"))
        value = {
          items: [
            {
              resultType: "MESSAGE",
              resultId: messageId,
              conversationId,
              messageId,
              title: "Kết quả tìm kiếm",
              subtitle: "Tin nhắn kiểm thử",
              sourceAccountName: "Nick kiểm thử",
            },
          ],
          pagination: { nextCursor: null },
          coverage: { note: "Dữ liệu đã đồng bộ" },
        };
      else if (endpoint.endsWith("/stream"))
        return route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: ": test\n\n",
        });
      else if (endpoint.endsWith("/tags")) value = [];
      else if (endpoint.endsWith("/friends"))
        value = { items: [], pagination: { hasMore: false } };
      return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    });
    await page.goto(`${base}/workspace/zalo?conversation=${conversationId}`);
    try {
      await page
        .getByRole("button", {
          name: "\u0051u\u1ea3n l\u00fd h\u1ed9i tho\u1ea1i",
          exact: true,
        })
        .click();
    } catch (error) {
      throw new Error(
        `Viewport ${width}: ${error.message}; page errors: ${errors.join("; ")}; UI: ${(await page.locator("body").innerText()).slice(-1800)}`,
      );
    }
    const dialog = page.locator("[data-zalo-context-panel]");
    const selectTool = async (label) => {
      const back = dialog.getByRole("button", {
        name: "\u0051uay l\u1ea1i qu\u1ea3n l\u00fd h\u1ed9i tho\u1ea1i",
        exact: true,
      });
      if (await back.isVisible()) await back.click();
      await dialog
        .getByRole("navigation")
        .getByRole("button", { name: new RegExp("^" + label) })
        .click();
    };
    await dialog.waitFor();
    await page.screenshot({
      path: `${process.env.TEMP ?? "."}/zalo-tools-${width}.png`,
    });
    const bounded = await dialog.boundingBox();
    assert(bounded && bounded.x >= 0 && bounded.x + bounded.width <= width + 1);
    await selectTool("\u0054\u00ecm ki\u1ebfm to\u00e0n b\u1ed9 Zalo");
    await dialog.getByLabel("Từ khóa tìm kiếm Zalo").fill("kiểm thử");
    await dialog.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
    await dialog.getByText("Kết quả tìm kiếm", { exact: true }).waitFor();
    await selectTool("Bình chọn");
    await dialog.getByText("Bình chọn kiểm thử", { exact: true }).waitFor();
    await dialog.getByLabel("Lựa chọn A").check();
    await dialog.getByRole("button", { name: "Bỏ phiếu", exact: true }).click();
    await page.waitForFunction(() =>
      document.body.textContent.includes("Zalo đã xác nhận"),
    );
    assert.deepEqual(mutations.at(-1).body.optionIds, [1]);
    assert.equal(mutations.at(-1).body.lookupPage, 1);
    await selectTool("Nhắc hẹn");
    await dialog
      .getByRole("button", { name: "Sửa nhắc hẹn", exact: true })
      .click();
    await dialog.getByLabel("Sửa tiêu đề nhắc hẹn").fill("Đã sửa kiểm thử");
    await dialog
      .getByRole("button", { name: "Lưu nhắc hẹn", exact: true })
      .click();
    await page.waitForFunction(() =>
      document.body.textContent.includes("Zalo đã xác nhận"),
    );
    assert.equal(mutations.at(-1).method, "PATCH");
    assert(/Z$/.test(mutations.at(-1).body.startsAt));
    const peerReminder = dialog
      .getByRole("article")
      .filter({ hasText: "Nhắc hẹn của thành viên" });
    assert.equal(
      await peerReminder
        .getByRole("button", { name: "Sửa nhắc hẹn", exact: true })
        .count(),
      0,
      "Only the creator can edit a reminder",
    );
    await peerReminder
      .getByRole("button", { name: "Hủy nhắc hẹn", exact: true })
      .click();
    await peerReminder
      .getByRole("button", { name: "Xác nhận hủy", exact: true })
      .click();
    await peerReminder.waitFor();
    assert(
      mutations.at(-1).endpoint.endsWith("/reminders/peer-reminder/cancel"),
      "Verified group admins can cancel another member's reminder",
    );
    await selectTool("Quản trị nhóm");
    await dialog.getByLabel("Tên nhóm mới").fill("Tên kiểm thử");
    await dialog
      .getByRole("button", { name: "Đổi tên nhóm", exact: true })
      .click();
    await dialog
      .getByRole("alert")
      .filter({ hasText: "Chưa xác nhận kiểm thử" })
      .waitFor();
    const firstId = mutations.at(-1).body.requestId;
    await dialog
      .getByRole("button", { name: "Đổi tên nhóm", exact: true })
      .click();
    await page.waitForFunction(() =>
      document.body.textContent.includes("Zalo đã xác nhận"),
    );
    assert.equal(
      mutations.at(-1).body.requestId,
      firstId,
      "Uncertain retries must retain requestId",
    );
    assert(
      await dialog
        .getByRole("checkbox", { name: "Chủ nhóm · OWNER" })
        .isDisabled(),
    );
    for (const [button, suffix] of [
      ["Xóa khỏi nhóm", "members/remove"],
      ["Bổ nhiệm quản trị", "admins"],
      ["Gỡ quyền quản trị", "admins/remove"],
    ]) {
      await dialog
        .getByRole("checkbox", { name: "Bạn kiểm thử · MEMBER" })
        .check();
      await dialog.getByRole("button", { name: button, exact: true }).click();
      await dialog
        .getByRole("button", { name: "Xác nhận", exact: true })
        .click();
      await dialog
        .getByRole("checkbox", { name: "Bạn kiểm thử · MEMBER" })
        .waitFor();
      await page.waitForFunction(() =>
        Array.from(
          document.querySelectorAll("[data-zalo-context-panel] label"),
        ).some(
          (label) =>
            label.querySelector('input[type="checkbox"]')?.checked === false &&
            label.textContent.includes("MEMBER"),
        ),
      );
      assert(mutations.at(-1).endpoint.endsWith(suffix));
      assert.deepEqual(mutations.at(-1).body.memberIds, ["9001"]);
      assert.equal(mutations.at(-1).body.confirm, true);
    }
    await dialog.getByLabel("Ảnh nhóm JPEG (tối đa 5 MB)").setInputFiles({
      name: "avatar.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from([255, 216, 255, 217]),
    });
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith(`/groups/${conversationId}/avatar`) &&
          response.request().method() === "POST",
      ),
      dialog.getByRole("button", { name: "Đổi ảnh nhóm", exact: true }).click(),
    ]);
    await dialog
      .getByRole("checkbox", { name: "Bạn kiểm thử · MEMBER" })
      .waitFor();
    assert.equal(mutations.at(-1).body.file.type, "image/jpeg");
    assert.equal(mutations.at(-1).body.confirm, "true");
    verified = false;
    await dialog
      .getByRole("button", { name: "Tải lại thông tin nhóm" })
      .click();
    await dialog
      .getByText("Chưa xác minh được quyền quản trị nhóm. Chỉ xem thông tin.")
      .waitFor();
    assert(
      await dialog
        .getByRole("button", { name: "Đổi tên nhóm", exact: true })
        .isDisabled(),
    );
    verified = true;
    await selectTool("Cài đặt riêng");
    await dialog
      .getByRole("button", { name: "Tắt thông báo", exact: true })
      .click();
    await page.waitForFunction(() =>
      document.body.textContent.includes("Đã lưu cài đặt"),
    );
    assert.equal(mutations.at(-1).body.durationSeconds, 3600);
    assert.equal(mutations.at(-1).body.syncToZalo, false);
    await selectTool("Tin nhắn thoại");
    await dialog.getByLabel("Tệp ghi âm AAC/M4A").setInputFiles({
      name: "invalid.webm",
      mimeType: "audio/webm",
      buffer: Buffer.from("invalid"),
    });
    await dialog.getByRole("alert").waitFor();
    assert(
      await dialog
        .getByRole("button", { name: "Gửi tin nhắn thoại", exact: true })
        .isDisabled(),
    );
    await dialog.getByLabel("Tệp ghi âm AAC/M4A").setInputFiles({
      name: "test.aac",
      mimeType: "audio/aac",
      buffer: Buffer.from([255, 241, 80, 128, 1, 127, 252, 0, 0, 0, 0, 0]),
    });
    await dialog
      .getByRole("button", { name: "Gửi tin nhắn thoại", exact: true })
      .click();
    await dialog
      .getByText("Zalo đã xác nhận thao tác.", { exact: true })
      .waitFor();
    assert(mutations.at(-1).endpoint.endsWith("/voice"));
    assert.equal(mutations.at(-1).body.file.type, "audio/aac");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page
      .getByRole("button", { name: "Tìm trong hội thoại", exact: true })
      .click();
    const composer = page.getByRole("textbox", {
      name: "Nội dung tin nhắn",
      exact: true,
    });
    await composer.fill("Bản nháp được giữ nguyên khi tìm kiếm");
    await page.evaluate(() => {
      window.__zaloChatNode = document.querySelector("[data-zalo-chat]");
    });
    await page
      .getByRole("textbox", { name: "Từ khóa trong hội thoại", exact: true })
      .fill("kiểm thử");
    await page.getByRole("button", { name: /Kết quả từ máy chủ/ }).waitFor();
    await dialog
      .getByRole("combobox", { name: "Lọc người gửi", exact: true })
      .selectOption("9001");
    await dialog.getByText("Ngày gửi", { exact: true }).click();
    await dialog.getByLabel("Từ ngày gửi", { exact: true }).fill("2024-01-01");
    await dialog.getByLabel("Đến ngày gửi", { exact: true }).fill("2024-12-31");
    await page.waitForResponse(
      (response) =>
        response.url().includes("/search?") &&
        response.url().includes("senderId=9001") &&
        response.url().includes("from=") &&
        response.url().includes("to="),
    );
    await dialog.getByRole("button", { name: /Kết quả từ máy chủ/ }).waitFor();
    const searchRequest = searchRequests.at(-1);
    assert.equal(searchRequest.senderId, "9001");
    assert.equal(
      searchRequest.from,
      new Date("2024-01-01T00:00:00").toISOString(),
    );
    assert.equal(
      searchRequest.to,
      new Date("2024-12-31T23:59:59.999").toISOString(),
    );
    await dialog.getByRole("button", { name: "Xem thêm", exact: true }).click();
    await page.waitForResponse((response) =>
      response.url().includes("cursor=next-page"),
    );
    await dialog.getByRole("button", { name: /Kết quả từ máy chủ/ }).click();
    await page.waitForFunction(
      (id) => document.activeElement?.id === `zalo-message-${id}`,
      searchTargetId,
    );
    assert.equal(
      contextReads,
      1,
      "Unloaded search results use the real context endpoint",
    );
    assert.equal(
      await page.locator(`[data-search-highlight="true"]`).getAttribute("id"),
      `zalo-message-${searchTargetId}`,
    );
    assert.equal(
      await composer.inputValue(),
      "Bản nháp được giữ nguyên khi tìm kiếm",
    );
    assert(
      await page.evaluate(
        () =>
          window.__zaloChatNode === document.querySelector("[data-zalo-chat]"),
      ),
      "Chat DOM must not remount",
    );
    const chatBounds = await page.locator("[data-zalo-chat]").boundingBox();
    const panelBounds = await dialog.boundingBox();
    assert(chatBounds && panelBounds);
    if (width >= 1024) {
      assert(chatBounds.width >= 300);
      assert(panelBounds.x >= chatBounds.x + chatBounds.width - 1);
    } else {
      assert(chatBounds.height >= 150);
      assert(panelBounds.y >= chatBounds.y + chatBounds.height - 1);
    }
    await page.screenshot({
      path: `${process.env.TEMP ?? "."}/zalo-search-panel-${width}.png`,
    });
    await page.getByRole("button", { name: "Thông tin hội thoại", exact: true }).click();
    await dialog.getByRole("heading", { name: "Thông tin nhóm Zalo", exact: true }).waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    await dialog.getByRole("button", { name: "Bình chọn nhóm", exact: true }).click();
    await dialog.getByText("Bình chọn kiểm thử", { exact: true }).waitFor();
    assert.equal(await composer.inputValue(), "Bản nháp được giữ nguyên khi tìm kiếm");
    await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" });
    const openTools = () =>
      page
        .getByRole("button", {
          name: "\u0051u\u1ea3n l\u00fd h\u1ed9i tho\u1ea1i",
          exact: true,
        })
        .click();
    for (const dismiss of ["close", "escape"]) {
      await openTools();
      await dialog.waitFor();
      assert.equal(
        await page.getByRole("dialog").count(),
        0,
        "Context panels are never modal",
      );
      await selectTool("\u0043\u00e0i \u0111\u1eb7t ri\u00eang");
      if (dismiss === "close")
        await dialog.getByRole("button", { name: /^\u0110\u00f3ng / }).click();
      else await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await page.evaluate(() => document.body.style.overflow), "");
    }
    pollDenied = true;
    await openTools();
    await dialog.waitFor();
    await selectTool("Bình chọn");
    await dialog
      .getByRole("alert")
      .filter({ hasText: "chưa được xác nhận là thành viên nhóm" })
      .waitFor();
    assert.equal(
      await dialog.getByText("Bình chọn kiểm thử", { exact: true }).count(),
      0,
    );
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    const readsBefore = pollReads;
    caps.phaseC2.polls.supported = false;
    await openTools();
    await dialog.waitFor();
    await selectTool("Bình chọn");
    await dialog
      .getByRole("status")
      .filter({ hasText: "Chưa hỗ trợ:" })
      .waitFor();
    assert.equal(
      pollReads,
      readsBefore,
      "Unsupported features must not issue requests",
    );
    assert.equal(
      await dialog
        .getByRole("button", { name: "Tạo bình chọn", exact: true })
        .count(),
      0,
    );
    caps.phaseC2.polls.supported = true;
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(errors.length, 0, errors.join("\n"));
    results.push({ width, passed: true, mutations: mutations.length });
    await context.close();
  }
  console.log(JSON.stringify({ routeAllowlist: "passed", browser: results }));
} finally {
  await browser.close();
}
