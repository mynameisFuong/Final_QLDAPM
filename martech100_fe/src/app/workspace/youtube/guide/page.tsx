"use client";

import { useState } from "react";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ArrowRight, BookOpen, CirclePlay, Info, Link2 } from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";

type Step = { title: string; description: string; action: string; note: string };
const connectSteps: Step[] = [
  { title: "Xem thông báo ứng dụng thử nghiệm", description: "Từ YouTube → Kết nối, bấm Kết nối YouTube. Nếu Google hiển thị thông báo ứng dụng chưa được xác minh như ảnh, hãy đọc thông tin trước khi tiếp tục.", action: "Tiếp tục", note: "Chỉ tiếp tục nếu bạn tin tưởng Martech100 và đã được mời thử nghiệm. Màn hình này có thể không xuất hiện hoặc xuất hiện ở thời điểm khác tùy phiên đăng nhập Google." },
  { title: "Đăng nhập tài khoản Google", description: "Nhập email hoặc chọn tài khoản Google có quyền quản lý kênh YouTube, bấm Tiếp theo và hoàn tất các bước đăng nhập Google yêu cầu.", action: "Tiếp theo", note: "Thông tin đăng nhập được nhập trên trang Google. Nếu đã đăng nhập, Google có thể bỏ qua màn hình này." },
  { title: "Chọn kênh YouTube", description: "Chọn tài khoản hoặc tài khoản thương hiệu tương ứng với kênh YouTube muốn quản lý. Kiểm tra kỹ tên kênh trước khi tiếp tục.", action: "Chọn kênh", note: "Ảnh minh họa là một ví dụ. Danh sách tài khoản và tên kênh thực tế phụ thuộc tài khoản Google của bạn." },
  { title: "Xem thông báo Google chưa xác minh", description: "Google hiển thị thông báo “Google chưa xác minh ứng dụng này”. Đọc thông báo và chỉ bấm Tiếp tục nếu bạn tin tưởng Martech100 và đã được mời sử dụng ứng dụng thử nghiệm.", action: "Tiếp tục", note: "Nếu bạn không nhận ra ứng dụng hoặc không muốn cấp quyền, chọn Quay lại trang an toàn. Thông báo này có thể không xuất hiện khi ứng dụng đã được xác minh." },
  { title: "Chọn quyền và hoàn tất kết nối", description: "Tại màn hình Martech100 Control Center muốn truy cập Tài khoản Google, đọc danh sách quyền. Nếu đồng ý, tích Chọn tất cả để cấp đủ quyền cho luồng kết nối hiện tại, cuộn xuống cuối trang rồi bấm Tiếp tục.", action: "Chọn tất cả → Tiếp tục", note: "Các quyền gồm quản lý video và bình luận, xem tài khoản YouTube và báo cáo Analytics. Sau khi Google chuyển về Martech100, kiểm tra kênh hiển thị Đã kết nối." },
];
const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900";

function ConnectionScreenshot({ index, title }: { index: number; title: string }) {
  const [failed, setFailed] = useState(false);
  const filename = `B${index + 1}.png`;
  const source = `/youtube-guide/${filename}`;

  return <figure className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950">
    {failed ? <div className="flex min-h-64 flex-col items-center justify-center gap-3 px-6 py-10 text-center"><BookOpen className="h-10 w-10 text-blue-500" /><p className="text-sm font-semibold">Ảnh hướng dẫn bước {index + 1}</p><p className="text-xs leading-6 text-slate-500 dark:text-slate-400">Đang chờ bổ sung ảnh {filename}.</p></div> : <a href={source} target="_blank" rel="noreferrer" aria-label={`Mở ảnh bước ${index + 1}: ${title}`} className={`block ${focus}`}><Image src={source} alt={`Bước ${index + 1}: ${title}`} width={2560} height={1440} unoptimized onError={() => setFailed(true)} className="h-auto w-full object-contain" /></a>}
    <figcaption className="border-t border-slate-200 px-4 py-3 text-xs leading-5 text-slate-500 dark:border-slate-800 dark:text-slate-400">Bước {index + 1}: {title}{!failed && " · Bấm vào ảnh để xem kích thước đầy đủ."}</figcaption>
  </figure>;
}

export default function YouTubeGuidePage() {
  const [index, setIndex] = useState(0);
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);
  const steps = connectSteps;
  const step = steps[index];
  const matchingSteps = steps.map((item, position) => ({ ...item, position })).filter((item) => `${item.title} ${item.description}`.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")));

  return <DashboardShell platform="youtube" activeItem="youtube-guide" searchValue={query} onSearchChange={setQuery} searchPlaceholder="Tìm bước hướng dẫn..." mobileTitle="Hướng dẫn YouTube">
    <main className="mx-auto w-full max-w-[1440px] px-4 py-6 text-slate-900 dark:text-slate-100 sm:px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="text-xs text-slate-500 dark:text-slate-400"><Link href="/workspace/youtube" className="hover:text-blue-600">YouTube</Link><span className="mx-2">/</span>Hướng dẫn</nav>
      <header className="mb-7 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div><div className="flex items-center gap-3"><BookOpen className="h-7 w-7 text-blue-600 dark:text-blue-400" /><h1 className="text-3xl font-semibold tracking-tight">Hướng dẫn sử dụng YouTube</h1></div><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">Kết nối kênh YouTube với Martech100 theo từng bước hướng dẫn bên dưới.</p></div>
        <Link href="/platforms/connections?platform=youtube&manage=youtube" className={`inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 ${focus}`}><Link2 className="h-4 w-4" />Đi tới Kết nối<ArrowRight className="h-4 w-4" /></Link>
      </header>


      <div className="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <nav aria-label="Các bước hướng dẫn" className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-24">
          <p className="px-3 pb-3 pt-2 text-sm font-semibold">Kết nối kênh của bạn</p>
          <ol className="space-y-1">{matchingSteps.map((item) => <li key={item.title}><button type="button" onClick={() => setIndex(item.position)} aria-current={index === item.position ? "step" : undefined} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm ${focus} ${index === item.position ? "bg-blue-50 font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300" : "text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800"}`}><span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs ${index === item.position ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 dark:border-slate-700"}`}>{item.position + 1}</span>{item.title}</button></li>)}</ol>
          {!matchingSteps.length && <p role="status" className="px-3 py-4 text-sm text-slate-500">Không tìm thấy bước phù hợp.</p>}
        </nav>

        <article className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900" aria-labelledby="guide-step-title">
          <div className="border-b border-slate-200 p-5 dark:border-slate-800 sm:p-7"><p className="text-sm font-medium text-blue-600 dark:text-blue-400">Bước {index + 1} / {steps.length}</p><h2 id="guide-step-title" className="mt-2 text-2xl font-semibold tracking-tight" aria-live="polite">{step.title}</h2><p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600 dark:text-slate-300">{step.description}</p></div>
          <div className="p-5 sm:p-7">
            <ConnectionScreenshot key={index} index={index} title={step.title} />
            <div className="mt-5 flex items-start gap-3 rounded-xl bg-blue-50 px-4 py-3 text-sm leading-6 text-blue-900 dark:bg-blue-500/10 dark:text-blue-200"><Info className="mt-1 h-4 w-4 shrink-0" /><p>{step.note}</p></div>
          </div>
          <footer className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-7"><button type="button" disabled={index === 0} onClick={() => setIndex((value) => value - 1)} className={`inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 ${focus}`}><ArrowLeft className="h-4 w-4" />Bước trước</button>{index < steps.length - 1 ? <button type="button" onClick={() => setIndex((value) => value + 1)} className={`inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 ${focus}`}>Tiếp theo<ArrowRight className="h-4 w-4" /></button> : <Link href="/platforms/connections?platform=youtube&manage=youtube" className={`inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 ${focus}`}>Thực hành ngay<ArrowRight className="h-4 w-4" /></Link>}</footer>
        </article>
      </div>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:p-6" aria-labelledby="bulk-guide-title"><div className="flex flex-wrap items-center gap-3"><CirclePlay className="h-5 w-5 text-blue-600 dark:text-blue-400" /><h2 id="bulk-guide-title" className="text-lg font-semibold">Đăng video hàng loạt</h2><span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">Đã có</span></div><p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-400">Trong cửa sổ Upload video, chọn Đăng lên nhiều kênh. Chọn một tệp MP4 tối đa 1 GB, tích các kênh đã kết nối và nhập thông tin dùng chung. Video được tải lên máy chủ một lần rồi đăng lần lượt lên từng kênh.</p><ol className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{["Chọn một video và nhiều kênh", "Nhập tiêu đề, mô tả dùng chung", "Xác nhận các kênh muốn đăng", "Xem kết quả và thử lại kênh lỗi"].map((label, position) => <li key={label} className="flex items-start gap-3 rounded-xl bg-slate-50 p-4 text-sm leading-6 dark:bg-slate-950"><span className="font-semibold tabular-nums text-blue-600 dark:text-blue-400">0{position + 1}</span>{label}</li>)}</ol></section>
      <p className="mt-5 text-center text-xs leading-5 text-slate-500 dark:text-slate-400">Màn hình Google có thể khác đôi chút tùy tài khoản và trạng thái đăng nhập. Ảnh hướng dẫn chỉ mang tính minh họa.</p>
    </main>
  </DashboardShell>;
}
