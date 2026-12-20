"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { useToolAction, useToolResource } from "./zalo-tools-api";
import { ZaloLeaveGroupDialog } from "./zalo-leave-group-dialog";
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
  groupName,
  onChanged,
  onLeftGroup,
}: {
  conversationId: string;
  groupName?: string;
  onChanged: () => void;
  onLeftGroup?: (conversationId: string, groupName: string) => void;
}) {
  const tz = useTranslations("inbox.zaloTools");
  const tzLeave = useTranslations("inbox.zalo");
  const resource = useToolResource<ToolGroup>(`groups/${conversationId}`);
  const action = useToolAction(conversationId);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [leaveOpen, setLeaveOpen] = useState(false);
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
      >{tz("reloadGroupDetails")}</button>
      {group && (
        <>
          <p className="text-sm">
            {group.name} {tz("role")} {group.permissions.role}
          </p>
          {!allowed && (
            <p className="text-sm text-amber-200">{tz("groupAdministrationPermissionsCouldNotBeVerifiedViewing")}</p>
          )}
          {group.completeness !== "COMPLETE" && (
            <p className="text-sm text-amber-200">{tz("theSyncedMemberListIsIncomplete")}</p>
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
              <ToolField label={tz("newGroupName")}>
                <input
                  className={toolInput}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={100}
                  required
                />
              </ToolField>
              <button className={toolButton} disabled={!name.trim()}>{tz("renameGroup")}</button>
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
              <ToolField label={tz("jpegGroupImageUpTo5Mb")}>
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
                        tz("chooseAJpegUpTo5Mb"),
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
              <button className={toolButton} disabled={!avatar}>{tz("changeGroupImage")}</button>
            </form>
            <p className="text-sm">{tz("selectUpTo50Members")}</p>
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
              >{tz("removeFromGroup")}</button>
              <button
                type="button"
                className={toolButton}
                disabled={!selected.length}
                onClick={() => setIntent("GRANT_ADMIN")}
              >{tz("makeAdministrator")}</button>
              <button
                type="button"
                className={toolButton}
                disabled={!selected.length}
                onClick={() => setIntent("REVOKE_ADMIN")}
              >{tz("removeAdministratorRole")}</button>
            </div>
            {intent && (
              <div className="grid gap-2 rounded-lg border border-amber-500 p-3">
                <p>{tz("confirm")}{" "}
                  {intent === "REMOVE"
                    ? tz("removeFromGroup2")
                    : intent === "GRANT_ADMIN"
                      ? tz("promoteToAdministrator")
                      : tz("removeAdministratorRole2")}{" "}
                  cho {selected.length} {tz("selectedMembers")}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={toolButton}
                    onClick={() => void submitMembers()}
                  >{tz("confirm")}</button>
                  <button
                    type="button"
                    className={toolButton}
                    onClick={() => setIntent(null)}
                  >{tz("cancel")}</button>
                </div>
              </div>
            )}
          </fieldset>
        </>
      )}
      {onLeftGroup && (
        <div className="border-t border-[#E8EDF5] pt-4 dark:border-[rgba(120,160,220,0.16)]">
          <button
            type="button"
            disabled={action.pending}
            onClick={() => setLeaveOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-600 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{tzLeave("leaveGroup")}</span>
          </button>
        </div>
      )}
      {leaveOpen && onLeftGroup && (
        <ZaloLeaveGroupDialog
          conversationId={conversationId}
          groupName={group?.name ?? groupName ?? tzLeave("zaloGroup")}
          onClose={() => setLeaveOpen(false)}
          onLeft={(leftConversationId) =>
            onLeftGroup(
              leftConversationId,
              group?.name ?? groupName ?? tzLeave("zaloGroup"),
            )
          }
        />
      )}
    </div>
  );
}
