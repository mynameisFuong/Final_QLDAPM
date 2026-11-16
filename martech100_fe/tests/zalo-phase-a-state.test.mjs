import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/app/workspace/zalo/zalo-phase-a-state.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { validateZaloUpload, mergeUploadResult, canRecallEverywhere, isSameSourceDestination } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
const limits = { maxFiles: 5, maxFileBytes: 100, maxTotalBytes: 250, allowedMimeTypes: ["image/png"] };
const file = (name, size, type = "image/png") => ({ name, size, type });

test("recall permission and forward destination stay on the source account", () => {
  assert.equal(canRecallEverywhere({ isFromSelf: true, undoneAt: null }, true, true), true);
  assert.equal(canRecallEverywhere({ isFromSelf: false, undoneAt: null }, true, true), false);
  assert.equal(canRecallEverywhere({ isFromSelf: true, undoneAt: null }, false, true), false);
  assert.equal(canRecallEverywhere({ isFromSelf: true, undoneAt: "now" }, true, true), false);
  assert.equal(isSameSourceDestination("account-a", "source", { account: { accountId: "account-a" }, conversationId: "target" }), true);
  assert.equal(isSameSourceDestination("account-a", "source", { account: { accountId: "account-b" }, conversationId: "target" }), false);
  assert.equal(isSameSourceDestination("account-a", "source", { account: { accountId: "account-a" }, conversationId: "source" }), false);
});

test("upload validates backend limits, types and traversal", () => {
  assert.equal(validateZaloUpload([file("a.png", 50)], limits), null);
  assert.match(validateZaloUpload(Array.from({ length: 6 }, () => file("a.png", 1)), limits), /tối đa/);
  assert.match(validateZaloUpload([file("a.png", 101)], limits), /Mỗi tệp/);
  assert.match(validateZaloUpload([file("a.png", 90), file("b.png", 90), file("c.png", 90)], limits), /Tổng dung lượng/);
  assert.match(validateZaloUpload([file("a.exe", 5, "application/octet-stream")], limits), /không được hỗ trợ/);
  assert.match(validateZaloUpload([file("a.exe", 5)], limits), /không được hỗ trợ/);
  assert.match(validateZaloUpload([file("../a.png", 5)], limits), /không được hỗ trợ/);
});

test("upload only reports success after per-file Zalo acknowledgement", () => {
  const entries = [{ id: "a", file: file("a.png", 5), status: "sending" }, { id: "b", file: file("b.png", 5), status: "sending" }];
  const result = mergeUploadResult(entries, ["a", "b"], [
    { index: 0, status: "SUCCESS", messageId: "ack", errorCode: null },
    { index: 1, status: "FAILED", messageId: null, errorCode: "ZALO_REJECTED" },
  ]);
  assert.deepEqual(result.map((entry) => entry.status), ["success", "failed"]);
  assert.equal(result[0].messageId, "ack");
  assert.equal(result[1].retryable, true);
  assert.equal(mergeUploadResult(entries, ["a", "b"], [{ index: 0, status: "FAILED", messageId: null, errorCode: "VALIDATION_REJECTED" }])[0].retryable, false);
  assert.equal(mergeUploadResult(entries, ["a", "b"], undefined)[0].status, "uncertain");
  assert.equal(mergeUploadResult(entries, ["a", "b"], [{ index: 0, status: "SUCCESS", messageId: null }])[0].status, "uncertain");
  const otherConversation = { id: "other", file: file("other.png", 5), status: "pending" };
  assert.equal(mergeUploadResult([...entries, otherConversation], ["a", "b"], [])[2].status, "pending");
});
