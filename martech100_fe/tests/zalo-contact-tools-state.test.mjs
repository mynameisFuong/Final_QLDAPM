import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../src/app/workspace/zalo/zalo-contact-tools-state.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const {
  filterSyncedZaloContacts,
  validateZaloGroupDraft,
  ZALO_CONTACT_API_SUPPORT,
} = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const conversations = [
  conversation("contact-a", "account-a", "USER", "Nguyễn Hà", "zalo-100"),
  conversation("contact-a-copy", "account-a", "USER", "Nguyễn Hà cũ", "zalo-100"),
  conversation("contact-b", "account-b", "USER", "Trần Minh", "zalo-200"),
  conversation("group-a", "account-a", "GROUP", "Nhóm MCI", "group-100"),
];

test("contact search stays inside one account, excludes groups and removes duplicates", () => {
  const result = filterSyncedZaloContacts(conversations, "account-a");
  assert.deepEqual(result.map((item) => item.conversationId), ["contact-a"]);
});

test("contact search matches Vietnamese names without requiring accents and matches Zalo id", () => {
  assert.equal(filterSyncedZaloContacts(conversations, "account-a", "nguyen ha").length, 1);
  assert.equal(filterSyncedZaloContacts(conversations, "account-b", "zalo-200").length, 1);
  assert.equal(filterSyncedZaloContacts(conversations, "account-a", "zalo-200").length, 0);
});

test("group draft validates account connection, member count and name length", () => {
  assert.deepEqual(
    validateZaloGroupDraft({ account: null, memberIds: [], groupName: "" }),
    ["Vui lòng chọn tài khoản Zalo.", "Chọn ít nhất một thành viên để tạo nhóm."],
  );
  assert.deepEqual(
    validateZaloGroupDraft({
      account: { accountId: "account-a", connected: false },
      memberIds: ["zalo-100"],
      groupName: "Nhóm thử",
    }),
    ["Tài khoản Zalo đang mất kết nối."],
  );
  assert.deepEqual(
    validateZaloGroupDraft({
      account: { accountId: "account-a", connected: true },
      memberIds: ["zalo-100", "zalo-100"],
      groupName: "MCI",
    }),
    [],
  );
  assert.equal(
    validateZaloGroupDraft({
      account: { accountId: "account-a", connected: true },
      memberIds: ["zalo-100"],
      groupName: "x".repeat(101),
    })[0],
    "Tên nhóm không được vượt quá 100 ký tự.",
  );
});

test("contact capabilities mirror the deployed backend contract", () => {
  assert.equal(ZALO_CONTACT_API_SUPPORT.conversationProfile, true);
  assert.equal(ZALO_CONTACT_API_SUPPORT.findPeople, true);
  assert.equal(ZALO_CONTACT_API_SUPPORT.listContacts, false);
  assert.equal(ZALO_CONTACT_API_SUPPORT.sendFriendRequest, true);
  assert.equal(ZALO_CONTACT_API_SUPPORT.createGroup, false);
});

function conversation(conversationId, accountId, threadType, name, threadId) {
  return {
    conversationId,
    threadId,
    threadType,
    name,
    avatarUrl: null,
    account: { accountId, name: accountId, connected: true },
  };
}
