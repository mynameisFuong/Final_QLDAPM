"use client";

import { useEffect, useRef, useState } from "react";
import type { ImageAsset } from "./excel-plan";
import styles from "./bulk-messaging.module.css";

const THUMB_SIZE = 160;

export function ImageThumb({ asset, label }: { asset?: ImageAsset; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!asset?.mime) return;
    let alive = true;
    createImageBitmap(new Blob([asset.bytes], { type: asset.mime }))
      .then((bitmap) => {
        const target = canvas.current;
        if (!alive || !target) return bitmap.close();
        const scale = Math.min(1, THUMB_SIZE / Math.max(bitmap.width, bitmap.height));
        target.width = Math.max(1, Math.round(bitmap.width * scale));
        target.height = Math.max(1, Math.round(bitmap.height * scale));
        target.getContext("2d")?.drawImage(bitmap, 0, 0, target.width, target.height);
        target.dataset.ready = "true";
        bitmap.close();
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [asset]);

  if (!asset?.mime || failed)
    return <span className={styles.thumbBroken}>Không hiển thị được ảnh</span>;
  return <canvas ref={canvas} className={styles.thumb} role="img" aria-label={label} />;
}
