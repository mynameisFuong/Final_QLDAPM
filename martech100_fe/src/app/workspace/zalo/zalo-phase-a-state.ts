export type UploadLimits = {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
  allowedMimeTypes: string[];
  maxFileBytesReason?: string;
};

export function canRecallEverywhere(
  message: { isFromSelf: boolean; undoneAt: string | null },
  connected: boolean,
  supported: boolean,
): boolean {
  return message.isFromSelf && !message.undoneAt && connected && supported;
}

export function isSameSourceDestination(
  sourceAccountId: string,
  sourceConversationId: string,
  target: { account: { accountId: string }; conversationId: string },
): boolean {
  return (
    target.account.accountId === sourceAccountId &&
    target.conversationId !== sourceConversationId
  );
}

const extensions: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/gif": ["gif"],
  "image/webp": ["webp"],
  "video/mp4": ["mp4"],
  "application/pdf": ["pdf"],
  "application/zip": ["zip"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [
    "docx",
  ],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [
    "pptx",
  ],
  "text/plain": ["txt"],
  "application/msword": ["doc"],
  "application/vnd.ms-excel": ["xls"],
};

export function zaloUploadMime(file: Pick<File, "type" | "name">): string {
  const mime = file.type.split(";")[0].trim().toLowerCase();
  if (mime && mime !== "application/octet-stream") return mime;
  const extension = file.name.toLowerCase().split(".").pop() ?? "";
  return (
    Object.entries(extensions).find(([, values]) =>
      values.includes(extension),
    )?.[0] ?? mime
  );
}

export function validateZaloUpload(
  files: Pick<File, "name" | "size" | "type">[],
  limits: UploadLimits,
): string | null {
  if (!files.length || files.length > limits.maxFiles)
    return `Chọn tối đa ${limits.maxFiles} tệp.`;
  if (files.some((file) => !file.size || file.size > limits.maxFileBytes))
    return `Mỗi tệp tối đa ${(limits.maxFileBytes / 1048576).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} MiB.${limits.maxFileBytesReason ? ` ${limits.maxFileBytesReason}` : ""}`;
  if (files.reduce((sum, file) => sum + file.size, 0) > limits.maxTotalBytes)
    return `Tổng dung lượng tối đa ${Math.floor(limits.maxTotalBytes / 1048576)} MB.`;
  if (
    files.some(
      (file) =>
        !limits.allowedMimeTypes.includes(zaloUploadMime(file)) ||
        /[\\/\x00-\x1f\x7f<>:"|?*\u202a-\u202e\u2066-\u2069]/.test(file.name) ||
        new TextEncoder().encode(file.name).length > 240 ||
        /[. ]$/.test(file.name) ||
        !extensions[zaloUploadMime(file)]?.includes(
          file.name.toLowerCase().split(".").pop() ?? "",
        ),
    )
  )
    return "Định dạng hoặc tên tệp không được hỗ trợ.";
  return null;
}

export type UploadStatus =
  "pending" | "uploading" | "sending" | "success" | "failed" | "uncertain";
export type QueuedZaloFile = {
  id: string;
  file: File;
  status: UploadStatus;
  messageId?: string;
  error?: string;
  requestId?: string;
  batchIndex?: number;
  retryable?: boolean;
};
export type BackendFileStatus = {
  index: number;
  status: "PENDING" | "SUCCESS" | "FAILED" | "UNCERTAIN";
  phase?: "pending" | "uploading" | "sending" | "sent" | "failed";
  retrySafe?: boolean;
  messageId: string | null;
  errorCode: string | null;
};

export function mergeUploadResult(
  entries: QueuedZaloFile[],
  submittedIds: string[],
  result: BackendFileStatus[] | undefined,
): QueuedZaloFile[] {
  return entries.map((entry) => {
    const index = submittedIds.indexOf(entry.id);
    if (index < 0) return entry;
    const file = result?.find((item) => item.index === index);
    return {
      ...entry,
      status:
        file?.status === "SUCCESS" && file.messageId
          ? "success"
          : file?.status === "FAILED"
            ? "failed"
            : "uncertain",
      messageId: file?.messageId ?? undefined,
      retryable:
        file?.status === "FAILED" &&
        file.retrySafe !== false &&
        file.errorCode !== "VALIDATION_REJECTED",
      error:
        file?.status === "FAILED"
          ? file.errorCode === "VALIDATION_REJECTED"
            ? "Tệp bị từ chối trước khi gửi; hãy chọn tệp khác."
            : "Zalo từ chối tệp này; có thể thử lại riêng."
          : file?.status === "SUCCESS"
            ? undefined
            : "Chưa xác nhận; không tự gửi lại.",
    };
  });
}
