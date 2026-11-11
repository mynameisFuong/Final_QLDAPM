"use client";

import { useEffect, useState } from "react";
import { useToolAction, useToolResource } from "./zalo-tools-api";
import {
  ToolFeedback,
  ToolField,
  ToolPagination,
  toolButton,
  toolInput,
} from "./zalo-tools-ui";

type Page<T> = { items: T[]; pagination: { hasMore: boolean } };
type Poll = {
  pollId: string;
  creatorId: string;
  question: string;
  closed: boolean;
  allowMultiChoices: boolean;
  allowAddNewOption: boolean;
  resultsVisible: boolean;
  expiresAt: number | null;
  lookupPage: number;
  options: {
    optionId: number;
    content: string;
    voted: boolean;
    votes: number | null;
  }[];
};
type Reminder = {
  reminderId: string;
  creatorId: string;
  title: string;
  startsAt: string;
  repeat: number;
  emoji?: string;
  lookupPage: number;
};
const lines = (text: string) => [
  ...new Set(
    text
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean),
  ),
];

export function ZaloPollTools({
  conversationId,
  ownUserId,
  canManage,
}: {
  conversationId: string;
  ownUserId?: string | null;
  canManage: boolean;
}) {
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const resource = useToolResource<Page<Poll>>(
    `conversations/${conversationId}/polls?page=${page}&limit=50`,
  );
  const action = useToolAction(conversationId);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState("");
  const [multi, setMulti] = useState(false);
  const [allowAdd, setAllowAdd] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [hideResults, setHideResults] = useState(false);
  const [expiresAt, setExpiresAt] = useState("");
  return (
    <div className="grid gap-4">
      <ToolFeedback
        loading={resource.loading}
        error={resource.error}
        notice={notice}
        action={action}
      />
      <button
        type="button"
        className={toolButton}
        onClick={resource.refresh}
        disabled={resource.loading || action.pending}
      >
        Tải lại bình chọn
      </button>
      <form
        className="grid gap-3 rounded-lg border border-slate-600 p-3"
        onSubmit={async (event) => {
          event.preventDefault();
          if (expiresAt && !validateFutureDate(event.currentTarget, expiresAt))
            return;
          if (
            await action.run(`conversations/${conversationId}/polls`, {
              question: question.trim(),
              options: lines(options),
              allowMultiChoices: multi,
              allowAddNewOption: allowAdd,
              isAnonymous: anonymous,
              hideVotePreview: hideResults,
              ...(expiresAt
                ? { expiresAt: new Date(expiresAt).toISOString() }
                : {}),
            })
          ) {
            setQuestion("");
            setOptions("");
            resource.refresh();
          }
        }}
      >
        <ToolField label="Câu hỏi bình chọn">
          <input
            className={toolInput}
            required
            maxLength={500}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            disabled={action.pending}
          />
        </ToolField>
        <ToolField label="Lựa chọn (mỗi dòng một lựa chọn, 2–20 dòng)">
          <textarea
            className={toolInput}
            required
            rows={3}
            value={options}
            onChange={(event) => setOptions(event.target.value)}
            disabled={action.pending}
          />
        </ToolField>
        <div className="grid gap-2 text-sm">
          <label>
            <input
              type="checkbox"
              checked={multi}
              onChange={(event) => setMulti(event.target.checked)}
              disabled={action.pending}
            />{" "}
            Chọn nhiều đáp án
          </label>
          <label>
            <input
              type="checkbox"
              checked={allowAdd}
              onChange={(event) => setAllowAdd(event.target.checked)}
              disabled={action.pending}
            />{" "}
            Cho phép thêm lựa chọn
          </label>
          <label>
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(event) => setAnonymous(event.target.checked)}
              disabled={action.pending}
            />{" "}
            Bình chọn ẩn danh
          </label>
          <label>
            <input
              type="checkbox"
              checked={hideResults}
              onChange={(event) => setHideResults(event.target.checked)}
              disabled={action.pending}
            />{" "}
            Ẩn kết quả trước khi bỏ phiếu
          </label>
        </div>
        <ToolField label="Hạn bình chọn (không bắt buộc)">
          <input
            className={toolInput}
            type="datetime-local"
            value={expiresAt}
            onChange={(event) => {
              event.target.setCustomValidity("");
              setExpiresAt(event.target.value);
            }}
            disabled={action.pending}
          />
        </ToolField>
        <button
          className={toolButton}
          disabled={
            action.pending ||
            !question.trim() ||
            lines(options).length < 2 ||
            lines(options).length > 20 ||
            lines(options).some((item) => item.length > 200)
          }
        >
          Tạo bình chọn
        </button>
      </form>
      {resource.data?.items.map((poll) => (
        <PollCard
          key={`${poll.pollId}:${poll.options.map((option) => `${option.optionId}:${option.voted}`).join()}`}
          poll={poll}
          conversationId={conversationId}
          canClose={poll.creatorId === ownUserId || canManage}
          onChanged={() => {
            setNotice("Zalo đã xác nhận thao tác. Đang tải lại kết quả.");
            resource.refresh();
          }}
        />
      ))}
      {resource.data?.items.length === 0 && (
        <p className="text-sm">Không có bình chọn ở trang này.</p>
      )}
      <ToolPagination
        page={page}
        onPage={setPage}
        loading={resource.loading || action.pending}
        hasMore={resource.data?.pagination.hasMore}
      />
    </div>
  );
}

function PollCard({
  poll,
  conversationId,
  canClose,
  onChanged,
}: {
  poll: Poll;
  conversationId: string;
  canClose: boolean;
  onChanged: () => void;
}) {
  const action = useToolAction(conversationId);
  const [choices, setChoices] = useState(
    poll.options
      .filter((option) => option.voted)
      .map((option) => option.optionId),
  );
  const [extra, setExtra] = useState("");
  const [confirmClose, setConfirmClose] = useState(false);
  const [expired, setExpired] = useState(() =>
    Boolean(poll.expiresAt && poll.expiresAt <= Date.now()),
  );
  useEffect(() => {
    if (!poll.expiresAt) return;
    const expires = poll.expiresAt;
    const delay = () =>
      Math.max(0, Math.min(2_147_483_647, expires - Date.now()));
    const check = () => {
      if (expires <= Date.now()) setExpired(true);
      else timer = setTimeout(check, delay());
    };
    let timer = setTimeout(check, delay());
    return () => clearTimeout(timer);
  }, [poll.expiresAt]);
  const closed = poll.closed || expired;
  const base = `conversations/${conversationId}/polls/${encodeURIComponent(poll.pollId)}`;
  const mutate = async (suffix: string, payload: Record<string, unknown>) => {
    if (
      await action.run(`${base}/${suffix}`, {
        ...payload,
        lookupPage: poll.lookupPage,
      })
    )
      onChanged();
  };
  return (
    <article className="grid gap-3 rounded-lg border border-slate-600 p-3">
      <h3 className="font-semibold">
        {poll.question}
        {closed ? " · Đã đóng" : ""}
      </h3>
      <ToolFeedback action={action} />
      {!poll.resultsVisible && (
        <p className="text-sm">Kết quả đang được ẩn theo cài đặt bình chọn.</p>
      )}
      {poll.options.map((option) => (
        <label
          key={option.optionId}
          className="flex min-h-11 items-center gap-2 text-sm"
        >
          <input
            type={poll.allowMultiChoices ? "checkbox" : "radio"}
            name={`poll-${poll.pollId}`}
            disabled={closed || action.pending}
            checked={choices.includes(option.optionId)}
            onChange={(event) =>
              setChoices((previous) =>
                poll.allowMultiChoices
                  ? event.target.checked
                    ? [...previous, option.optionId]
                    : previous.filter((id) => id !== option.optionId)
                  : [option.optionId],
              )
            }
          />
          {option.content}
          {option.votes !== null ? ` · ${option.votes} phiếu` : ""}
        </label>
      ))}
      {!closed && (
        <>
          <button
            type="button"
            className={toolButton}
            disabled={action.pending || !choices.length}
            onClick={() => void mutate("votes", { optionIds: choices })}
          >
            Bỏ phiếu
          </button>
          {poll.allowAddNewOption && (
            <form
              className="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void mutate("options", { options: lines(extra) });
              }}
            >
              <ToolField label="Thêm lựa chọn (mỗi dòng một lựa chọn)">
                <textarea
                  className={toolInput}
                  value={extra}
                  onChange={(event) => setExtra(event.target.value)}
                  required
                  disabled={action.pending}
                />
              </ToolField>
              <button
                className={toolButton}
                disabled={
                  action.pending ||
                  !lines(extra).length ||
                  lines(extra).length > 20 ||
                  lines(extra).some((item) => item.length > 200)
                }
              >
                Thêm lựa chọn
              </button>
            </form>
          )}
          {canClose &&
            (confirmClose ? (
              <div className="flex flex-wrap gap-2">
                <span className="w-full text-sm">Đóng bình chọn này?</span>
                <button
                  type="button"
                  className={toolButton}
                  disabled={action.pending}
                  onClick={() => void mutate("close", {})}
                >
                  Xác nhận đóng
                </button>
                <button
                  type="button"
                  className={toolButton}
                  disabled={action.pending}
                  onClick={() => setConfirmClose(false)}
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={toolButton}
                onClick={() => setConfirmClose(true)}
              >
                Đóng bình chọn
              </button>
            ))}
        </>
      )}
    </article>
  );
}

export function ZaloReminderTools({
  conversationId,
  ownUserId,
  canManage,
}: {
  conversationId: string;
  ownUserId?: string | null;
  canManage: boolean;
}) {
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const resource = useToolResource<Page<Reminder>>(
    `conversations/${conversationId}/reminders?page=${page}&limit=50`,
  );
  const [editing, setEditing] = useState<Reminder | null>(null);
  const action = useToolAction(conversationId);
  const [cancelId, setCancelId] = useState<string | null>(null);
  return (
    <div className="grid gap-4">
      <ToolFeedback
        loading={resource.loading}
        error={resource.error}
        notice={notice}
        action={action}
      />
      <button
        type="button"
        className={toolButton}
        onClick={resource.refresh}
        disabled={resource.loading || action.pending}
      >
        Tải lại nhắc hẹn
      </button>
      <ReminderForm
        key={editing?.reminderId ?? "new"}
        conversationId={conversationId}
        reminder={editing}
        onSaved={() => {
          setNotice("Zalo đã xác nhận nhắc hẹn.");
          setEditing(null);
          resource.refresh();
        }}
        onCancel={() => setEditing(null)}
      />
      {resource.data?.items.map((reminder) => (
        <article
          key={reminder.reminderId}
          className="grid gap-2 rounded-lg border border-slate-600 p-3"
        >
          <h3 className="font-semibold">
            {reminder.emoji} {reminder.title}
          </h3>
          <p className="text-sm">
            {new Date(reminder.startsAt).toLocaleString("vi-VN", {
              timeZone: "Asia/Ho_Chi_Minh",
            })}{" "}
            (giờ Việt Nam) ·{" "}
            {
              ["Không lặp", "Hằng ngày", "Hằng tuần", "Hằng tháng"][
                reminder.repeat
              ]
            }
          </p>
          {(reminder.creatorId === ownUserId || canManage) && (
            <div className="flex flex-wrap gap-2">
              {reminder.creatorId === ownUserId && (
                <button
                  type="button"
                  className={toolButton}
                  disabled={action.pending}
                  onClick={() => {
                    setEditing(reminder);
                    setCancelId(null);
                  }}
                >
                  Sửa nhắc hẹn
                </button>
              )}
              <button
                type="button"
                className={toolButton}
                disabled={action.pending}
                onClick={() => setCancelId(reminder.reminderId)}
              >
                Hủy nhắc hẹn
              </button>
              {cancelId === reminder.reminderId && (
                <div className="w-full space-y-2">
                  <p className="text-sm">Xác nhận hủy “{reminder.title}”?</p>
                  <button
                    type="button"
                    className={toolButton}
                    disabled={action.pending}
                    onClick={async () => {
                      if (
                        await action.run(
                          `conversations/${conversationId}/reminders/${encodeURIComponent(reminder.reminderId)}/cancel`,
                          { lookupPage: reminder.lookupPage },
                        )
                      ) {
                        setCancelId(null);
                        resource.refresh();
                      }
                    }}
                  >
                    Xác nhận hủy
                  </button>
                  <button
                    type="button"
                    className={toolButton}
                    disabled={action.pending}
                    onClick={() => setCancelId(null)}
                  >
                    Quay lại
                  </button>
                </div>
              )}
            </div>
          )}
        </article>
      ))}
      {resource.data?.items.length === 0 && (
        <p className="text-sm">Không có nhắc hẹn ở trang này.</p>
      )}
      <ToolPagination
        page={page}
        onPage={setPage}
        loading={resource.loading || action.pending}
        hasMore={resource.data?.pagination.hasMore}
      />
    </div>
  );
}

function ReminderForm({
  conversationId,
  reminder,
  onSaved,
  onCancel,
}: {
  conversationId: string;
  reminder: Reminder | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const action = useToolAction(conversationId);
  const [title, setTitle] = useState(reminder?.title ?? "");
  const [startsAt, setStartsAt] = useState(() => {
    if (!reminder) return "";
    const date = new Date(reminder.startsAt);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);
  });
  const [repeat, setRepeat] = useState(reminder?.repeat ?? 0);
  const [emoji, setEmoji] = useState(reminder?.emoji ?? "");
  return (
    <form
      className="grid gap-3 rounded-lg border border-slate-600 p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!validateFutureDate(event.currentTarget, startsAt)) return;
        if (
          await action.run(
            `conversations/${conversationId}/reminders${reminder ? `/${encodeURIComponent(reminder.reminderId)}` : ""}`,
            {
              title: title.trim(),
              startsAt: new Date(startsAt).toISOString(),
              repeat,
              emoji,
              ...(reminder ? { lookupPage: reminder.lookupPage } : {}),
            },
            reminder ? "PATCH" : "POST",
          )
        ) {
          setTitle("");
          setStartsAt("");
          onSaved();
        }
      }}
    >
      <ToolFeedback action={action} />
      <ToolField
        label={reminder ? "Sửa tiêu đề nhắc hẹn" : "Tiêu đề nhắc hẹn mới"}
      >
        <input
          className={toolInput}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={500}
          required
          disabled={action.pending}
        />
      </ToolField>
      <ToolField label="Thời gian (múi giờ thiết bị)">
        <input
          className={toolInput}
          type="datetime-local"
          value={startsAt}
          onChange={(event) => {
            event.target.setCustomValidity("");
            setStartsAt(event.target.value);
          }}
          required
          disabled={action.pending}
        />
      </ToolField>
      <ToolField label="Lặp lại">
        <select
          className={toolInput}
          value={repeat}
          onChange={(event) => setRepeat(Number(event.target.value))}
          disabled={action.pending}
        >
          {["Không lặp", "Hằng ngày", "Hằng tuần", "Hằng tháng"].map(
            (label, index) => (
              <option key={index} value={index}>
                {label}
              </option>
            ),
          )}
        </select>
      </ToolField>
      <ToolField label="Biểu tượng (không bắt buộc)">
        <input
          className={toolInput}
          value={emoji}
          onChange={(event) => setEmoji(event.target.value)}
          maxLength={16}
          disabled={action.pending}
        />
      </ToolField>
      <button
        className={toolButton}
        disabled={action.pending || !title.trim() || !startsAt}
      >
        {reminder ? "Lưu nhắc hẹn" : "Tạo nhắc hẹn"}
      </button>
      {reminder && (
        <button
          type="button"
          className={toolButton}
          disabled={action.pending}
          onClick={onCancel}
        >
          Hủy chỉnh sửa
        </button>
      )}
    </form>
  );
}

function validateFutureDate(form: HTMLFormElement, value: string): boolean {
  const input = form.querySelector<HTMLInputElement>(
    'input[type="datetime-local"]',
  );
  const valid =
    Number.isFinite(Date.parse(value)) && Date.parse(value) > Date.now();
  input?.setCustomValidity(valid ? "" : "Chọn thời gian trong tương lai.");
  if (!valid) input?.reportValidity();
  return valid;
}
