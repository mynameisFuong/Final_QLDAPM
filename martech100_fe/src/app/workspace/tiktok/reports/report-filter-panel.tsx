"use client";

import { CloseIcon, FilterIcon, SearchIcon } from "@/app/workspace/components/icons";
import {
  changePlatform,
  DEFAULT_FILTERS,
  DURATION_RANGES,
  QUICK_FILTER_OPTIONS,
  SORT_OPTIONS,
  SYNC_STATUS_OPTIONS,
  VIEW_RANGES,
  type ReportFilters,
} from "./report-filters";

type Props = {
  filters: ReportFilters;
  onChange: (filters: ReportFilters) => void;
  accounts: Array<{ openId: string; displayName: string }>;
  matchingCount: number;
  totalCount: number;
  loading: boolean;
};

const controlClass = "mt-2 h-10 w-full min-w-0 rounded-xl border border-[#DDE5F1] bg-[#FAFBFD] px-3 text-sm text-[#34465F] outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
const labelClass = "block min-w-0 text-xs font-semibold text-[#62728A] dark:text-slate-400";

export function ReportFilterPanel({ filters, onChange, accounts, matchingCount, totalCount, loading }: Props) {
  const isTikTok = filters.platform === "TikTok";
  const update = (patch: Partial<ReportFilters>) => onChange({ ...filters, ...patch });
  const chips: Array<{ label: string; clear: () => void }> = [];
  if (filters.platform !== "all") chips.push({ label: filters.platform, clear: () => onChange(changePlatform(filters, "all")) });
  if (isTikTok && filters.accountId !== "all") chips.push({ label: accounts.find((account) => account.openId === filters.accountId)?.displayName || "Tài khoản đã chọn", clear: () => update({ accountId: "all" }) });
  if (isTikTok && filters.viewRange !== "all") chips.push({ label: `View: ${VIEW_RANGES[filters.viewRange].label}`, clear: () => update({ viewRange: "all" }) });
  if (filters.minInteractions !== "") chips.push({ label: `Tương tác ≥ ${filters.minInteractions}`, clear: () => update({ minInteractions: "" }) });
  if (filters.minComments !== "") chips.push({ label: `Bình luận ≥ ${filters.minComments}`, clear: () => update({ minComments: "" }) });
  if (filters.minShares !== "") chips.push({ label: `Chia sẻ ≥ ${filters.minShares}`, clear: () => update({ minShares: "" }) });
  if (isTikTok && filters.minEngagement !== "") chips.push({ label: `ER ≥ ${filters.minEngagement}%`, clear: () => update({ minEngagement: "" }) });
  if (isTikTok && filters.durationRange !== "all") chips.push({ label: DURATION_RANGES[filters.durationRange].label, clear: () => update({ durationRange: "all" }) });
  if (isTikTok && filters.syncStatus !== "all") chips.push({ label: SYNC_STATUS_OPTIONS[filters.syncStatus], clear: () => update({ syncStatus: "all" }) });
  if (filters.quickFilter !== "all") chips.push({ label: `Lọc nhanh: ${QUICK_FILTER_OPTIONS[filters.quickFilter]}`, clear: () => update({ quickFilter: "all" }) });
  if (filters.search.trim()) chips.push({ label: `Từ khóa: ${filters.search.trim()}`, clear: () => update({ search: "" }) });

  return (
    <section aria-labelledby="report-filter-title" className="mt-6 rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300"><FilterIcon className="h-4 w-4" /></span>
          <div>
            <h2 id="report-filter-title" className="text-sm font-bold text-[#17243D] dark:text-white">Bộ lọc báo cáo</h2>
            <p className="mt-1 text-xs leading-5 text-[#8492A8] dark:text-slate-400">Lọc nội dung theo hiệu suất; chọn TikTok để dùng thêm thời lượng và trạng thái đồng bộ.</p>
          </div>
        </div>
        <button type="button" onClick={() => onChange({ ...DEFAULT_FILTERS })} disabled={chips.length === 0 && filters.sort === DEFAULT_FILTERS.sort} className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-[#62728A] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-400 dark:hover:bg-white/5"><CloseIcon className="h-3.5 w-3.5" /> Xóa bộ lọc</button>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className={labelClass}>Nền tảng
          <select value={filters.platform} onChange={(event) => onChange(changePlatform(filters, event.target.value as ReportFilters["platform"]))} className={controlClass}>
            <option value="all">Tất cả nền tảng</option><option value="TikTok">TikTok</option><option value="Facebook">Facebook</option>
          </select>
        </label>
        <label className={labelClass}>Tài khoản TikTok
          <select value={filters.accountId} disabled={!isTikTok || accounts.length === 0} onChange={(event) => update({ accountId: event.target.value })} className={controlClass}>
            <option value="all">{accounts.length === 0 ? "Chưa có tài khoản kết nối" : "Tất cả tài khoản"}</option>
            {accounts.map((account) => <option key={account.openId} value={account.openId}>{account.displayName}</option>)}
          </select>
        </label>
        <label className={`${labelClass} sm:col-span-2`}>Từ khóa / hashtag
          <span className="relative block"><SearchIcon className="pointer-events-none absolute left-3 top-5 h-4 w-4 text-slate-400" /><input type="search" value={filters.search} onChange={(event) => update({ search: event.target.value })} placeholder="Tìm nội dung, #hashtag hoặc tên kênh..." className={`${controlClass} pl-9`} /></span>
        </label>
        <label className={labelClass}>Khoảng lượt xem
          <select value={filters.viewRange} disabled={!isTikTok} onChange={(event) => update({ viewRange: event.target.value as ReportFilters["viewRange"] })} className={controlClass}>
            {Object.entries(VIEW_RANGES).map(([value, range]) => <option key={value} value={value}>{range.label}</option>)}
          </select>
        </label>
        <label className={labelClass}>Tương tác tối thiểu
          <input type="number" min="0" step="1" inputMode="numeric" value={filters.minInteractions} onChange={(event) => { if (!event.target.value || Number(event.target.value) >= 0) update({ minInteractions: event.target.value }); }} placeholder="Ví dụ: 100" className={controlClass} />
        </label>
        <label className={labelClass}>ER tối thiểu (%)
          <input type="number" min="0" step="any" inputMode="decimal" disabled={!isTikTok} value={filters.minEngagement} onChange={(event) => { if (!event.target.value || Number(event.target.value) >= 0) update({ minEngagement: event.target.value }); }} placeholder="Ví dụ: 5" className={controlClass} />
        </label>
        <label className={labelClass}>Sắp xếp nội dung
          <select value={filters.sort} onChange={(event) => update({ sort: event.target.value as ReportFilters["sort"] })} className={controlClass}>
            {Object.entries(SORT_OPTIONS).map(([value, label]) => <option key={value} value={value} disabled={!isTikTok && (value === "views" || value === "engagement")}>{label}</option>)}
          </select>
        </label>
        <label className={labelClass}>Lọc nhanh
          <select value={filters.quickFilter} onChange={(event) => update({ quickFilter: event.target.value as ReportFilters["quickFilter"] })} className={controlClass}>
            {Object.entries(QUICK_FILTER_OPTIONS).map(([value, label]) => <option key={value} value={value} disabled={!isTikTok && value === "syncAttention"}>{label}</option>)}
          </select>
        </label>
        <label className={labelClass}>Bình luận tối thiểu
          <input type="number" min="0" step="1" inputMode="numeric" value={filters.minComments} onChange={(event) => { if (!event.target.value || Number(event.target.value) >= 0) update({ minComments: event.target.value }); }} placeholder="Ví dụ: 10" className={controlClass} />
        </label>
        <label className={labelClass}>Chia sẻ tối thiểu
          <input type="number" min="0" step="1" inputMode="numeric" value={filters.minShares} onChange={(event) => { if (!event.target.value || Number(event.target.value) >= 0) update({ minShares: event.target.value }); }} placeholder="Ví dụ: 5" className={controlClass} />
        </label>
        <label className={labelClass}>Thời lượng video
          <select value={filters.durationRange} disabled={!isTikTok} onChange={(event) => update({ durationRange: event.target.value as ReportFilters["durationRange"] })} className={controlClass}>
            {Object.entries(DURATION_RANGES).map(([value, range]) => <option key={value} value={value}>{range.label}</option>)}
          </select>
        </label>
        <label className={labelClass}>Trạng thái đồng bộ
          <select value={filters.syncStatus} disabled={!isTikTok} onChange={(event) => update({ syncStatus: event.target.value as ReportFilters["syncStatus"] })} className={controlClass}>
            {Object.entries(SYNC_STATUS_OPTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#EDF1F7] pt-4 dark:border-slate-800">
        <div className="flex min-w-0 flex-wrap gap-2">
          {chips.length === 0 ? <span className="text-xs text-[#8492A8] dark:text-slate-500">Đang hiển thị toàn bộ nội dung trong kỳ.</span> : chips.map((chip) => (
            <button key={chip.label} type="button" onClick={chip.clear} aria-label={`Bỏ bộ lọc ${chip.label}`} className="flex max-w-full items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20"><span className="truncate">{chip.label}</span><CloseIcon className="h-3 w-3 shrink-0" /></button>
          ))}
        </div>
        <p role="status" className="shrink-0 text-xs text-[#75849C] dark:text-slate-400">{loading ? "Đang tải báo cáo…" : <><strong className="text-[#17243D] dark:text-white">{matchingCount}</strong> / {totalCount} nội dung phù hợp</>}</p>
      </div>
    </section>
  );
}
