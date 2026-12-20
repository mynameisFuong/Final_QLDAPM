import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
function load(file) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const result = { exports: {} };
  vm.runInNewContext(code, {
    module: result,
    exports: result.exports,
    URLSearchParams,
  });
  return result.exports;
}
const { videoFiltersCodec: codec } = load("../videos/video-filters.ts");
test("restores canonical video filters, normalizes API content type and preserves unrelated query state", () => {
  const params = new URLSearchParams(
    "channel=a&type=photo&period=custom&from=2026-11-01&to=2026-11-30&sort=engagement&view=list&q=hello",
  );
  const filters = codec.read(params);
  assert.equal(filters.account, "a");
  assert.equal(filters.contentType, "PHOTO");
  assert.equal(filters.sort, "engagement");
  codec.write(params, "f", filters);
  assert.equal(params.get("type"), "photo");
  assert.equal(params.get("from"), "2026-11-01");
  assert.equal(params.get("view"), "list");
  assert.equal(params.get("q"), "hello");
});
test("migrates old f.* links and removes default values from URLs", () => {
  const params = new URLSearchParams(
    "f.account=legacy&f.contentType=VIDEO&f.period=7&f.sort=views",
  );
  const filters = codec.read(params);
  codec.write(params, "f", filters);
  assert.equal(params.get("channel"), "legacy");
  assert.equal(params.get("type"), "video");
  assert.equal(params.get("period"), "7");
  assert.equal(params.has("f.account"), false);
  const empty = new URLSearchParams();
  codec.write(empty, "f", codec.read(empty));
  assert.equal(empty.toString(), "");
});
test("rejects invalid enums and numeric filters while keeping valid filters", () => {
  const filters = codec.read(
    new URLSearchParams(
      "type=shorts&period=invalid&sort=bad&source=bad&minViews=-1&channel=valid",
    ),
  );
  assert.equal(filters.contentType, "all");
  assert.equal(filters.period, "all");
  assert.equal(filters.sort, "newest");
  assert.equal(filters.minViews, "0");
  assert.equal(filters.account, "valid");
});
test("preset ranges remove custom dates from the video URL", () => {
  const params = new URLSearchParams("period=7&from=2026-11-01&to=2026-11-30");
  codec.write(params, "f", codec.read(params));
  assert.equal(params.has("from"), false);
  assert.equal(params.has("to"), false);
});
