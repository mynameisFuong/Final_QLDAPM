import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function loadTabTitleModule() {
  const source = await readFile(
    new URL("../src/lib/notification-tab-title.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}

const { formatTabBadge, stripTabBadge, formatTabTitle, DEFAULT_TAB_TITLE } =
  await loadTabTitleModule();

test("returns no prefix when unreadCount is zero, negative, or non-finite", () => {
  assert.equal(formatTabBadge(0), null);
  assert.equal(formatTabBadge(-3), null);
  assert.equal(formatTabBadge(Number.NaN), null);
  assert.equal(formatTabTitle(0), DEFAULT_TAB_TITLE);
  assert.equal(formatTabTitle(-1, "Platform Hub | Martech100"), "Platform Hub | Martech100");
});

test("shows exact count for 1 through 5", () => {
  assert.equal(formatTabTitle(1), "(1) Martech100 Social Hub");
  assert.equal(formatTabTitle(3), "(3) Martech100 Social Hub");
  assert.equal(formatTabTitle(5), "(5) Martech100 Social Hub");
});

test("caps counts above 5 at 5+", () => {
  assert.equal(formatTabTitle(6), "(5+) Martech100 Social Hub");
  assert.equal(formatTabTitle(99), "(5+) Martech100 Social Hub");
  assert.equal(formatTabTitle(414), "(5+) Martech100 Social Hub");
});

test("preserves per-route title and strips existing badges without double-prefixing", () => {
  assert.equal(
    formatTabTitle(3, "Platform Hub | Martech100"),
    "(3) Platform Hub | Martech100",
  );
  assert.equal(
    formatTabTitle(7, "(2) Martech100 Social Hub"),
    "(5+) Martech100 Social Hub",
  );
  assert.equal(
    formatTabTitle(0, "(5+) Platform Hub | Martech100"),
    "Platform Hub | Martech100",
  );
  assert.equal(stripTabBadge("(1) (5+) "), DEFAULT_TAB_TITLE);
});
