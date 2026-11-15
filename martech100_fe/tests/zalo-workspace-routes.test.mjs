import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../src/app/workspace/zalo/zalo-workspace-routes.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { ZALO_WORKSPACE_ROUTES } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

test("Zalo personal sidebar exposes the six product destinations in order", () => {
  assert.deepEqual(
    ZALO_WORKSPACE_ROUTES.map(({ label, href }) => ({ label, href })),
    [
      { label: "Tổng quan", href: "/workspace/zalo/overview" },
      { label: "Tin nhắn", href: "/workspace/zalo" },
      { label: "Gửi tin nhắn hàng loạt", href: "/workspace/zalo/bulk-messaging" },
      { label: "Danh bạ", href: "/workspace/zalo/contacts" },
      { label: "Báo cáo", href: "/workspace/zalo/dashboard" },
      { label: "Quản lý tài khoản", href: "/workspace/zalo/integrations" },
    ],
  );
  assert.equal(new Set(ZALO_WORKSPACE_ROUTES.map((item) => item.id)).size, 6);
});

test("every Zalo sidebar destination has a page file", async () => {
  await Promise.all(
    ZALO_WORKSPACE_ROUTES.map(({ href }) => {
      const suffix = href.replace(/^\/workspace\/zalo\/?/, "");
      return access(
        new URL(
          `../src/app/workspace/zalo/${suffix ? `${suffix}/` : ""}page.tsx`,
          import.meta.url,
        ),
      );
    }),
  );
});

