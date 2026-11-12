"use client";

import { useState } from "react";
import { useToolAction, useToolResource } from "./zalo-tools-api";
import {
  ToolFeedback,
  ToolField,
  toolButton,
  toolInput,
} from "./zalo-tools-ui";

export type ToolGroup = {
  conversationId: string;
  sourceAccountId: string;
  name: string | null;
  creatorId: string | null;
  completeness: string;
  members: { userId: string; displayName: string | null; role: string }[];
  permissions: { role: string; canManage: boolean; verified: boolean };
};

export function ZaloGroupTools({
  conversationId,
  onChanged,
}: {
  conversationId: string;
  onChanged: () => void;
}) {
  const resource = useToolResource<ToolGroup>(`groups/${conversationId}`);
  const action = useToolAction(conversationId);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [intent, setIntent] = useState<
    "REMOVE" | "GRANT_ADMIN" | "REVOKE_ADMIN" | null
  >(null);
  const group = resource.data;
  const allowed = Boolean(
    group?.permissions.verified && group.permissions.canManage,
  );
  const changed = () => {
    resource.refresh();
    setSelected([]);
    setIntent(null);
    onChanged();
  };
  const submitMembers = async () => {
    if (!intent || !allowed || !selected.length) return;
    const suffix = {
      REMOVE: "members/remove",
      GRANT_ADMIN: "admins",
      REVOKE_ADMIN: "admins/remove",
    }[intent];
    if (
      await action.run(`groups/${conversationId}/${suffix}`, {
        confirm: true,
        memberIds: selected,
      })
    )
      changed();
  };
  return (
    <div className="grid gap-4">
      <ToolFeedback
        loading={resource.loading}
        error={resource.error}
        action={action}
      />
      <button
        type="button"
        className={toolButton}
        onClick={resource.refresh}
        disabled={resource.loading || action.pending}
      >
        Tải lại thông tin nhóm
      </button>
      {group && (
        <>
          <p className="text-sm">
            {group.name} · Quyền: {group.permissions.role}
          </p>
          {!allowed && (
            <p className="text-sm text-amber-200">
              Chưa xác minh được quyền quản trị nhóm. Chỉ xem thông tin.
            </p>
          )}
          {group.completeness !== "COMPLETE" && (
            <p className="text-sm text-amber-200">
              Danh sách thành viên đã đồng bộ chưa đầy đủ.
            </p>
          )}
          <fieldset
            disabled={!allowed || action.pending}
            className="grid gap-3"
          >
            <form
              className="grid gap-2"
              onSubmit={async (event) => {
                event.preventDefault();
                if (
                  await action.run(
                    `groups/${conversationId}/name`,
                    { name: name.trim(), confirm: true },
                    "PATCH",
                  )
                ) {
                  setName("");
                  changed();
                }
              }}
            >
              <ToolField label="Tên nhóm mới">
                <input
                  className={toolInput}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={100}
                  required
                />
              </ToolField>
              <button className={toolButton} disabled={!name.trim()}>
                Đổi tên nhóm
              </button>
            </form>
            <form
              className="grid gap-2"
              onSubmit={async (event) => {
                event.preventDefault();
                if (!avatar) return;
                const body = new FormData();
                body.set("file", avatar);
                body.set("confirm", "true");
                if (
                  await action.run(
                    `groups/${conversationId}/avatar`,
                    body,
                    "POST",
                    `${avatar.name}:${avatar.size}:${avatar.lastModified}`,
                  )
                ) {
                  setAvatar(null);
                  changed();
                }
              }}
            >
              <ToolField label="Ảnh nhóm JPEG (tối đa 5 MB)">
                <input
                  type="file"
                  accept="image/jpeg,.jpg,.jpeg"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (
                      file &&
                      (file.size > 5 * 1024 * 1024 ||
                        !/\.jpe?g$/i.test(file.name))
                    ) {
                      event.target.setCustomValidity(
                        "Chọn ảnh JPEG tối đa 5 MB.",
                      );
                      setAvatar(null);
                    } else {
                      event.target.setCustomValidity("");
                      setAvatar(file ?? null);
                    }
                  }}
                  required
                />
              </ToolField>
              <button className={toolButton} disabled={!avatar}>
                Đổi ảnh nhóm
              </button>
            </form>
            <p className="text-sm">Chọn thành viên (tối đa 50):</p>
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {group.members.map((member) => (
                <label
                  key={member.userId}
                  className="flex min-h-11 items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(member.userId)}
                    disabled={
                      member.role === "OWNER" ||
                      (selected.length >= 50 &&
                        !selected.includes(member.userId))
                    }
                    onChange={(event) => {
                      setIntent(null);
                      setSelected((previous) =>
                        event.target.checked
                          ? [...previous, member.userId]
                          : previous.filter((id) => id !== member.userId),
                      );
                    }}
                  />
                  {member.displayName ?? member.userId} · {member.role}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={toolButton}
                disabled={!selected.length}
                onClick={() => setIntent("REMOVE")}
              >
                Xóa khỏi nhóm
              </button>
              <button
                type="button"
                className={toolButton}
                disabled={!selected.length}
                onClick={() => setIntent("GRANT_ADMIN")}
              >
                Bổ nhiệm quản trị
              </button>
              <button
                type="button"
                className={toolButton}
                disabled={!selected.length}
                onClick={() => setIntent("REVOKE_ADMIN")}
              >
                Gỡ quyền quản trị
              </button>
            </div>
            {intent && (
              <div className="grid gap-2 rounded-lg border border-amber-500 p-3">
                <p>
                  Xác nhận{" "}
                  {intent === "REMOVE"
                    ? "xóa khỏi nhóm"
                    : intent === "GRANT_ADMIN"
                      ? "bổ nhiệm quản trị"
                      : "gỡ quyền quản trị"}{" "}
                  cho {selected.length} thành viên đã chọn?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={toolButton}
                    onClick={() => void submitMembers()}
                  >
                    Xác nhận
                  </button>
                  <button
                    type="button"
                    className={toolButton}
                    onClick={() => setIntent(null)}
                  >
                    Hủy
                  </button>
                </div>
              </div>
            )}
          </fieldset>
        </>
      )}
    </div>
  );
}
