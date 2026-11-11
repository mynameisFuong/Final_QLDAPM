"use client";

import { memo, useState } from "react";
import { ChevronLeft, ChevronRight, Image as ImageIcon, MessageSquareText } from "lucide-react";
import { ImageThumb } from "./bulk-image-thumb";
import { PageJump } from "./bulk-pager";
import type { ImageAsset, PlanRow, SheetPlan } from "./excel-plan";
import styles from "./bulk-messaging.module.css";

const PAGE_SIZE = 8;

const PlanRowCard = memo(function PlanRowCard({
  row,
  images,
}: {
  row: PlanRow;
  images: Record<string, ImageAsset>;
}) {
  return (
    <li className={styles.planCard}>
      <div className={styles.planCardHead}>
        <strong>{row.phone}</strong>
        <span>
          Dòng Excel {row.rowNumber} · {row.parts.length} tin
        </span>
      </div>
      {row.parts.length ? (
        <ol className={styles.planParts}>
          {row.parts.map((part, index) => (
            <li key={index} className={styles.planPart}>
              <span className={styles.partIndex}>{index + 1}</span>
              <span className={styles.partTag}>
                {part.kind === "image" ? <ImageIcon size={11} /> : <MessageSquareText size={11} />}
                Tin {part.column}
              </span>
              {part.kind === "text" ? (
                <p>{part.text}</p>
              ) : (
                <ImageThumb asset={images[part.imageId]} label={`Ảnh của tin ${part.column}`} />
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className={styles.help}>Không có nội dung — khách này sẽ được bỏ qua.</p>
      )}
    </li>
  );
});

export function BulkPlanPreview({ plan }: { plan: SheetPlan }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(plan.rows.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = plan.rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  return (
    <section className={`${styles.monitor} ${styles.section}`} aria-label="Xem trước nội dung">
      <div className={styles.campaignSummary}>
        <div className={styles.campaignName}>
          <h3>Xem trước nội dung gửi</h3>
        </div>
        <div className={styles.campaignMeta}>
          <span>
            <strong>{plan.rows.length.toLocaleString("vi-VN")}</strong> khách
          </span>
          <span>
            <strong>{plan.textMessages.toLocaleString("vi-VN")}</strong> tin văn bản
          </span>
          <span>
            <strong>{plan.imageMessages.toLocaleString("vi-VN")}</strong> ảnh (
            {plan.uniqueImages.toLocaleString("vi-VN")} ảnh khác nhau)
          </span>
        </div>
      </div>
      <ol className={styles.planList}>
        {rows.map((row) => (
          <PlanRowCard key={row.rowNumber} row={row} images={plan.images} />
        ))}
      </ol>
      <div className={styles.pagination}>
        <PageJump page={current} pages={pages} onChange={setPage} />
        <div>
          <button
            type="button"
            disabled={current <= 1}
            onClick={() => setPage(current - 1)}
            aria-label="Trang trước"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            disabled={current >= pages}
            onClick={() => setPage(current + 1)}
            aria-label="Trang sau"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </section>
  );
}
