"use client";

import styles from "./bulk-messaging.module.css";

export function PageJump({
  page,
  pages,
  onChange,
}: {
  page: number;
  pages: number;
  onChange: (page: number) => void;
}) {
  return (
    <label className={styles.pageJump}>
      Trang
      <input
        key={page}
        type="number"
        min={1}
        max={pages}
        defaultValue={page}
        aria-label="Đến trang"
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          const next = Math.min(
            pages,
            Math.max(1, Math.trunc(Number(event.currentTarget.value)) || page),
          );
          if (next !== page) onChange(next);
          else event.currentTarget.value = String(page);
        }}
      />
      / {pages}
    </label>
  );
}
