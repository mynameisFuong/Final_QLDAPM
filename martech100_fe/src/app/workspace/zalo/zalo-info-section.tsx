import type { ReactNode } from "react";
import styles from "./zalo-inbox.module.css";

export function ZaloInfoSection({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return <details className={styles.infoSection} open={defaultOpen}><summary>{title}</summary><div>{children}</div></details>;
}
