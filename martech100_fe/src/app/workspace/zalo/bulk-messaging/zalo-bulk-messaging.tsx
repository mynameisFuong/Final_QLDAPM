"use client";

import Link from "next/link";
import {
  Check,
  CheckCheck,
  CircleAlert,
  Clock3,
  FileSpreadsheet,
  MessageSquareText,
  Users,
} from "lucide-react";
import { BulkCampaignMonitor } from "./bulk-campaign-monitor";
import { BulkCampaignSetup } from "./bulk-campaign-setup";
import { BulkPlanPreview } from "./bulk-plan-preview";
import { BulkMessagingShell, HISTORY_HREF } from "./bulk-messaging-shell";
import { useBulkMessaging, type CreateInput } from "./use-bulk-messaging";
import { useExcelPlan } from "./use-excel-plan";
import styles from "./bulk-messaging.module.css";

function EmptyMonitor() {
  return (
    <section className={`${styles.monitor} ${styles.section}`}>
      <div className={styles.monitorEmpty}>
        <div className={styles.emptyIllustration}>
          <FileSpreadsheet size={37} />
          <span>
            <Check size={16} />
          </span>
        </div>
        <h3>Sẵn sàng cho chiến dịch tiếp theo</h3>
        <p>
          Chọn nick Zalo và nhập Excel để xem trước khách hàng cùng nội dung tin
          nhắn ngay tại đây.
        </p>
        <div className={styles.emptyFeatures}>
          <span>
            <Users size={15} />
            Danh sách khách
          </span>
          <span>
            <MessageSquareText size={15} />
            Tin nhắn linh hoạt
          </span>
          <span>
            <CheckCheck size={15} />
            Kết quả realtime
          </span>
        </div>
      </div>
    </section>
  );
}

type Create = ReturnType<typeof useBulkMessaging>;

function CreateWorkspace({ create }: { create: Create }) {
  const plan = useExcelPlan();
  const { accounts, active } = create;
  const ready = plan.state.status === "ready" ? plan.state : null;
  const previewable = !!ready && !ready.plan.problem && ready.plan.rows.length > 0;
  return (
    <div className={styles.layout}>
      <div className={styles.setup}>
        <BulkCampaignSetup
          accounts={accounts}
          plan={plan}
          importing={create.importing}
          locked={!!active}
          onCreate={(input: CreateInput) => void create.createCampaign(input)}
        />
      </div>
      {active ? (
        <BulkCampaignMonitor
          key={active.id}
          campaignId={active.id}
          initial={active}
          accounts={accounts}
          onCancel={create.cancelActive}
          onStatusChange={create.handleStatusChange}
        />
      ) : previewable && ready ? (
        <BulkPlanPreview
          key={`${ready.file.name}-${ready.file.size}-${ready.file.lastModified}`}
          plan={ready.plan}
        />
      ) : (
        <EmptyMonitor />
      )}
    </div>
  );
}

function CreateCampaign() {
  const create = useBulkMessaging();
  return (
    <>
      {create.error && (
        <div role="alert" className={styles.errorBanner}>
          <CircleAlert size={18} />
          <span>{create.error}</span>
        </div>
      )}
      {create.notice && (
        <div role="status" className={styles.noticeBanner}>
          <Check size={18} />
          <span>{create.notice.message}</span>
          {create.notice.showHistory && (
            <Link href={HISTORY_HREF} className={styles.noticeLink}>
              Xem lịch sử
            </Link>
          )}
        </div>
      )}
      {!create.active && !create.notice?.showHistory && create.unfinished > 0 && (
        <div role="status" className={styles.infoBanner}>
          <Clock3 size={18} />
          <span>
            Có {create.unfinished} chiến dịch chưa hoàn tất đang được lưu trong
            Lịch sử.
          </span>
          <Link href={HISTORY_HREF} className={styles.noticeLink}>
            Xem lịch sử
          </Link>
        </div>
      )}
      <CreateWorkspace key={create.formKey} create={create} />
      <p className={styles.footnote}>
        “Thành công” nghĩa là Zalo đã chấp nhận tin nhắn. Chiến dịch tự tạm dừng
        khi gặp giới hạn hoặc phản hồi không chắc chắn.
      </p>
    </>
  );
}

export function ZaloBulkMessaging() {
  return (
    <BulkMessagingShell>
      <CreateCampaign />
    </BulkMessagingShell>
  );
}
