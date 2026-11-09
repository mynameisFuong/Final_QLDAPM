"use client";

import {
  LuFile,
  LuFileArchive,
  LuFileAudio,
  LuFileCode,
  LuFileImage,
  LuFileSpreadsheet,
  LuFileText,
  LuFileVideo,
} from "react-icons/lu";

/**
 * A generic icon per mimeType, for a file card that isn't an image/video/audio.
 * Each branch renders a statically-known icon component directly (never a
 * dynamically resolved one held in a variable), which is what lets a
 * React Compiler lint rule treat this as a stable render instead of
 * "a component created during render".
 */
export function AttachmentTypeIcon({
  mimeType,
  className,
}: {
  mimeType?: string;
  className?: string;
}) {
  const type = mimeType?.toLowerCase() ?? "";
  if (type.includes("pdf") || type.includes("word") || type === "application/msword")
    return <LuFileText className={className} />;
  if (type.includes("sheet") || type.includes("excel") || type === "text/csv")
    return <LuFileSpreadsheet className={className} />;
  if (type.includes("zip") || type.includes("rar") || type.includes("7z") || type.includes("tar"))
    return <LuFileArchive className={className} />;
  if (type.startsWith("text/") || type.includes("json") || type.includes("xml"))
    return <LuFileCode className={className} />;
  if (type.startsWith("image/")) return <LuFileImage className={className} />;
  if (type.startsWith("video/")) return <LuFileVideo className={className} />;
  if (type.startsWith("audio/")) return <LuFileAudio className={className} />;
  return <LuFile className={className} />;
}
