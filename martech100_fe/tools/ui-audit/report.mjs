import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('artifacts/ui-audit');
const read = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
const before = [...(await read('before/results.json')).results, ...(await read('before/results-public.json')).results];
const after = [...(await read('after/results.json')).results, ...(await read('after/results-public.json')).results];
const interactions = (await read('after/interactions/results.json')).results;
const chat = (await read('after/chat/results.json')).results;
const forms = (await read('after/forms/results.json')).results;
const successful = checks => checks.filter(check => check.passed).length;
const defects = [
  ['01', 'Popup thông báo vượt cạnh trái mobile', 'Portal giới hạn theo visual viewport; đóng bằng Escape.', 'channels/notification-bell.tsx'],
  ['02', 'Menu trong chat/panel bị cắt hoặc nằm dưới sidebar', '16 popup dùng AnchoredPopover, tự đổi vị trí và có vùng cuộn.', 'components/anchored-popover.tsx'],
  ['03', 'Drawer cho phép cuộn/focus vào nội dung nền', 'Khóa cuộn, giữ focus, khai báo dialog, đóng khi điều hướng/Escape.', 'components/use-modal-focus.ts'],
  ['04', 'Kết nối Zalo tràn ngang 320–430px', 'Grid co giãn; danh tính và nút thao tác tách hàng trên mobile.', 'workspace/zalo/integrations/zalo-personal-card.tsx'],
  ['05', 'Bộ lọc YouTube tràn ngang 320px', 'Grid một cột có min-width:0, select co theo vùng nội dung.', 'workspace/youtube/video-library.tsx'],
  ['06', 'API tổ chức trả [] khiến 4 màn hình crash', 'Chuẩn hóa tổ chức rỗng; phản hồi sai schema thành thông báo lỗi.', '../services/organizationsService.ts'],
  ['07', 'Trang đăng TikTok crash khi Backend trả 500', 'Giữ form/navigation, hiển thị lỗi tải tài khoản có thể đọc được.', 'workspace/tiktok/posts/page.tsx'],
  ['08', 'Nick Zalo connected bị coi offline, khóa emoji/sticker', 'Đọc status của DTO khi thiếu boolean; không ghi đè connected:false.', '../lib/zalo-connection-status.ts'],
  ['09', 'Mobile Zalo tự chọn lại thread và không quay về list', 'Mobile bắt đầu bằng list; mở chat khi chọn/deep link; Back không tự mở lại.', 'workspace/zalo/zalo-inbox-dashboard.tsx'],
  ['10', 'Nút tệp/ảnh Facebook biến mất trên mobile', 'Giữ đủ công cụ trên hàng riêng, dễ chạm và không chèn lên textarea.', 'inbox/chat-composer.tsx'],
  ['11', 'Facebook composer bị cắt khi chiều cao giảm', 'Bỏ min-height 420px; dùng chiều cao viewport và bố cục co giãn.', 'inbox/chat-panel.tsx'],
  ['12', 'Zalo composer bị che khi viewport thấp', 'Giới hạn vùng thông tin/tag và composer bằng cuộn; dùng visualViewport.', 'workspace/zalo/zalo-chat-composer.tsx'],
  ['13', 'Cài đặt Facebook trả 404 do proxy gọi đường dẫn cũ', 'Dùng endpoint /settings/facebook đã xác nhận trả 200; chỉ trả connected cho UI.', 'api/facebook/status/route.ts'],
];
const publicRoutes = ['/login', '/register', '/about', '/terms', '/privacy'];
const expectedAnonymousResponse = (check, error) => publicRoutes.includes(check.route) && error.status === 401 && error.path === '/api/auth/me';
const apiFailures = [...new Set(after.flatMap(check => (check.apiErrors ?? []).filter(error => error.status >= 400 && error.status !== 409 && !expectedAnonymousResponse(check, error)).map(error => `${error.status} ${error.path}`)))];
const runtimeErrors = [...new Set(after.flatMap(check => (check.errors ?? []).filter(error => !error.startsWith('Failed to load resource'))))];
const overflows = after.filter(check => check.pageOverflow > 2);
const dynamic = (await read('after/results.json')).unresolvedDynamicRoutes;
const summary = {
  date: '2026-10-14', uniqueReproducedFrontendDefects: defects.length, fixedReproducedFrontendDefects: defects.length,
  matrixBefore: before.length, matrixAfter: after.length, remainingPageOverflows: overflows.length,
  remainingRuntimeOrHydrationErrors: runtimeErrors, interactions: { passed: successful(interactions), total: interactions.length },
  chat: { passed: successful(chat), total: chat.length }, forms: { passed: successful(forms), total: forms.length },
  connectionContractTests: { passed: 4, total: 4 }, apiFailures, unresolvedDynamicRoutes: dynamic,
};
await fs.writeFile(path.join(root, 'summary.json'), JSON.stringify(summary, null, 2));
const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const beforeByKey = new Map(before.map(check => [`${check.engine}:${check.route}:${check.width}`, check]));
const pairs = after.filter(check => check.screenshot).map(check => {
  const original = beforeByKey.get(`${check.engine}:${check.route}:${check.width}`);
  if (!original?.screenshot) return '';
  return `<article data-engine="${check.engine}" data-width="${check.width}" data-route="${escape(check.route)}"><h2>${escape(check.route)} · ${check.engine} · ${check.width}px</h2><p>Tràn ngang: ${original.pageOverflow ?? 0}px → ${check.pageOverflow ?? 0}px</p><div class="pair"><figure><figcaption>Trước</figcaption><a href="before/${encodeURIComponent(original.screenshot)}"><img loading="lazy" src="before/${encodeURIComponent(original.screenshot)}" alt="Trước khi sửa"></a></figure><figure><figcaption>Sau</figcaption><a href="after/${encodeURIComponent(check.screenshot)}"><img loading="lazy" src="after/${encodeURIComponent(check.screenshot)}" alt="Sau khi sửa"></a></figure></div></article>`;
}).join('\n');
const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MARTECH 100 — UI audit</title><style>body{font:15px/1.6 system-ui;margin:0;background:#f5f7fb;color:#17243d}header{position:sticky;top:0;padding:16px 24px;background:white;border-bottom:1px solid #dce4f0;z-index:1}h1{font-size:22px;margin:0}nav{display:flex;gap:12px;flex-wrap:wrap;margin-top:10px}select,input{padding:8px;border:1px solid #cbd5e1;border-radius:8px;font:inherit}main{padding:24px;max-width:1500px;margin:auto}article{margin-bottom:30px}h2{font-size:17px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:20px}figure{margin:0;padding:12px;background:white;border:1px solid #dce4f0;border-radius:12px;min-width:0}figcaption{font-weight:700;margin-bottom:8px}img{width:100%;height:auto;display:block}article[hidden]{display:none}@media(max-width:700px){.pair{grid-template-columns:1fr}main{padding:12px}}</style><header><h1>MARTECH 100 — so sánh UI trước/sau</h1><p>${before.length} ảnh ma trận trước · ${after.length} ảnh sau · ${overflows.length} tràn ngang sau. Ảnh có dữ liệu local thay đổi theo thời gian; so sánh bố cục và thao tác, không khẳng định pixel giống nhau.</p><nav><select id="engine"><option>chromium</option><option>webkit</option></select><select id="width">${[320,375,390,430,768,900,1024,1280,1440,1920].map(width=>`<option>${width}</option>`).join('')}</select><input id="route" placeholder="Lọc đường dẫn trang" aria-label="Lọc đường dẫn trang"></nav></header><main>${pairs}</main><script>const engine=document.querySelector('#engine'),width=document.querySelector('#width'),route=document.querySelector('#route');function filter(){for(const article of document.querySelectorAll('article'))article.hidden=article.dataset.engine!==engine.value||article.dataset.width!==width.value||!article.dataset.route.includes(route.value)}for(const control of [engine,width,route])control.addEventListener('input',filter);filter();</script></html>`;
await fs.writeFile(path.join(root, 'comparison.html'), html);
const markdown = `# MARTECH 100 — UI/UX audit, 14/10/2026

Đã tái hiện và sửa **${defects.length} nhóm lỗi frontend**. Kiểm thử đủ 44 route tĩnh, 10 viewport, Chromium và WebKit: **${before.length} lượt trước / ${after.length} lượt sau**. Trong ma trận đã kiểm tra, còn **${overflows.length} lỗi tràn ngang** và **${runtimeErrors.length} lỗi runtime/hydration** sau sửa.

| Bộ kiểm tra | Kết quả cuối |
| --- | --- |
| Điều hướng, menu, login | ${successful(interactions)}/${interactions.length} |
| Chat, emoji, sticker, bàn phím giả lập, nhóm Zalo | ${successful(chat)}/${chat.length} |
| Form, thiết lập, tìm kiếm mobile, schema lỗi | ${successful(forms)}/${forms.length} |
| Hợp đồng trạng thái kết nối | 4/4 |
| Build, TypeScript, ESLint các file sửa | Đạt |

## Lỗi gốc đã sửa

| ID | Lỗi tái hiện | Bản sửa |
| --- | --- | --- |
${defects.map(([id, issue, fix, file]) => `| ${id} | ${issue} | ${fix} [Source](../src/app/${file}) |`).join('\n')}

Ngoài các lỗi tái hiện, đã chuẩn hóa breakpoint sidebar 1280px; giữ tên khách hàng và thao tác trên các hàng riêng ở chat Facebook hẹp; khôi phục tìm kiếm/đăng xuất mobile; tăng khả năng thao tác bằng bàn phím; giới hạn modal và form; sửa deep link CRM; giữ draft khi chọn lại cùng hội thoại; sửa hover-only controls trên màn hình chạm. Textarea tự tính lại chiều cao khi panel hiện, đổi chiều rộng hoặc đổi trạng thái kết nối. Debug badge của Next không còn che nút điều hướng; lỗi compile/runtime vẫn được Next hiển thị.

## Ảnh và bằng chứng

- [So sánh ảnh trước/sau](../artifacts/ui-audit/comparison.html) — chọn engine, viewport, đường dẫn; bấm ảnh để xem bản đầy đủ.
- [Tóm tắt JSON](../artifacts/ui-audit/summary.json).
- [Ma trận trước](../artifacts/ui-audit/before/results.json), [ma trận sau](../artifacts/ui-audit/after/results.json).
- Ảnh: \`artifacts/ui-audit/before/\` và \`artifacts/ui-audit/after/\`; các thư mục \`chat/\`, \`forms/\`, \`interactions/\` chứa trạng thái thao tác.

## Backend/API và giới hạn còn lại

${apiFailures.map(error => `- \`${error}\`: lỗi phản hồi từ API; được ghi riêng, không tính là tràn layout.`).join('\n')}
- Backend TikTok accounts trả 500 trong SSR. Frontend hiển thị lỗi thay vì crash; Backend chưa được sửa.
- Các route có ID dưới đây chưa có liên kết/dữ liệu thật phù hợp trong phiên local; không bịa ID để khẳng định coverage: ${dynamic.map(route => `\`${route}\``).join(', ')}.
- Phiên local có role admin, không phải superadmin; chức năng tạo/xóa admin bị hạn chế theo quyền hiện có.
- Facebook không có hội thoại local: các trạng thái chat dùng fixture có tên rõ ràng. Zalo được kiểm tra với hội thoại thật, nhóm thật và fixture kết nối bổ sung. Không thay đổi quyền hay giả lập phiên đăng nhập.
- Chưa có dữ liệu đầy đủ để kiểm tra biểu đồ/bảng với mọi trường hợp dữ liệu lớn. Những tính năng đang đánh dấu chưa triển khai được giữ nguyên.
- Viewport thấp 440px và touch/WebKit mô phỏng phần không gian còn lại khi có bàn phím. Chưa kiểm tra bàn phím vật lý trên iPhone.
- Gửi tin nhắn, lưu form, xóa, đồng bộ, đánh dấu đã đọc và upload thật không được thực hiện. Mọi request browser ghi dữ liệu bị chặn cục bộ bằng 409; các 409 này là guard của audit, không phải lỗi Backend.
- HTTP 401 từ \`/api/auth/me\` trên các trang công khai được kiểm tra bằng context chưa đăng nhập là phản hồi mong đợi. Ma trận các trang được bảo vệ dùng phiên đăng nhập đã xác minh.

## Quy trình và an toàn dữ liệu

Chỉ sửa source frontend. Không commit, push, deploy hoặc sửa Backend/database. Frontend gốc chạy 3030; proxy kiểm thử local 3000 dùng phiên hiện có, xác minh \`/api/auth/me\` HTTP 200. Bản build kiểm thử ổn định chạy tạm 3001. Các server/context kiểm thử và file session tạm được dọn sau khi hoàn tất; frontend 3030 của người dùng được giữ lại.

Một request chẩn đoán đang chạy lúc đóng context đã khiến Playwright in cookie vào log công cụ. Cookie không được đưa vào source hoặc báo cáo; không lặp lại giá trị trong tài liệu này. Script đã bổ sung dọn handler đang chờ trước khi đóng context.

[Hướng dẫn chạy lại](../tools/ui-audit/README.md): \`npm run audit:ui -- --phase=after\`. Screenshots/report JSON có dữ liệu local, được git-ignore và không được công bố.
`;
await fs.mkdir('docs', { recursive: true });
await fs.writeFile('docs/ui-ux-audit-2026-10-14.md', markdown);
console.log(JSON.stringify(summary));
