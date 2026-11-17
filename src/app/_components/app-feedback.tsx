"use client";

import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import type { ActionState } from "@/server/action-result";
import type { Option, Survey } from "@/server/app-feedback";
import {
  ActionForm,
  FieldMessage,
  NoticeArea,
  SubmitButton,
  useNotice,
} from "./action-form";
import { Icon } from "./icons";

type Action = (s: ActionState, f: FormData) => Promise<ActionState>;

const STAR_TEXT = [
  "",
  "Rất khó dùng",
  "Khó dùng",
  "Tạm được",
  "Dễ dùng",
  "Rất dễ dùng",
];
const COMMENT_MAX = 500;

const noop = () => () => {};

/** Màn đang mở và thiết bị, gửi kèm để quản trị tìm lại lỗi. Không chứa thông tin người bệnh. */
function ContextFields() {
  const path = usePathname();
  const device = useSyncExternalStore(noop, () => `${navigator.userAgent} · ${window.innerWidth}x${window.innerHeight}`, () => "");
  return (
    <>
      <input type="hidden" name="page" value={path} />
      <input type="hidden" name="device" value={device} />
    </>
  );
}

function Choices({
  name,
  options,
  required,
  legend,
}: {
  name: string;
  options: Option[];
  required?: boolean;
  legend: string;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-[15px] font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.code} className="chip min-h-11">
            <input
              type="radio"
              name={name}
              value={o.code}
              required={required}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
      <FieldMessage name={name} />
    </fieldset>
  );
}

function Comment({
  label,
  placeholder,
  optional = true,
}: {
  label: string;
  placeholder: string;
  optional?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[15px] font-semibold">
        {label}
        {optional && (
          <span className="font-normal text-muted"> (không bắt buộc)</span>
        )}
      </span>
      <textarea
        name="comment"
        rows={3}
        maxLength={COMMENT_MAX}
        placeholder={placeholder}
        className="inp min-h-24 py-3"
      />
      <FieldMessage name="comment" />
      <span className="meta">
        Không ghi họ tên, số điện thoại hay bệnh của người bệnh.
      </span>
    </label>
  );
}

/** Các ô của form báo lỗi. */
export function BugFields({ types }: { types: Option[] }) {
  return (
    <>
      <ContextFields />
      <Choices
        name="choice"
        options={types}
        required
        legend="Chuyện gì xảy ra?"
      />
      <Comment
        label="Mô tả thêm"
        placeholder="Ví dụ: bấm Lưu ở phòng 501 thì báo lỗi, đã thử 2 lần"
      />
    </>
  );
}

/** Các ô của form khảo sát: số sao, 1 câu chọn, 1 ô viết không bắt buộc. */
export function SurveyFields({ survey }: { survey: Survey }) {
  return (
    <>
      <ContextFields />
      <fieldset className="flex flex-col items-center gap-1.5">
        <legend className="mb-2 w-full text-center text-[15px] font-semibold">
          Bạn thấy app dùng thế nào?
        </legend>
        <div className="stars flex flex-row-reverse gap-1">
          {[5, 4, 3, 2, 1].map((s) => (
            <label key={s} className="cursor-pointer" title={STAR_TEXT[s]}>
              <input
                type="radio"
                name="stars"
                value={s}
                required
                className="peer sr-only"
              />
              <span aria-hidden className="block px-1 text-[40px] leading-none">
                ★
              </span>
              <span className="sr-only">
                {s} sao, {STAR_TEXT[s]}
              </span>
            </label>
          ))}
        </div>
        <span className="meta">1 sao: rất khó dùng · 5 sao: rất dễ dùng</span>
        <FieldMessage name="stars" />
      </fieldset>
      <Choices
        name="choice"
        options={survey.options}
        legend={survey.question}
      />
      <Comment label={survey.textLabel} placeholder={survey.placeholder} />
    </>
  );
}

/** Hộp thoại gắn thẳng vào body (menu tài khoản là <details>, đóng lại thì nội dung bên trong bị ẩn). */
function Dialog({
  dialogRef,
  title,
  children,
}: {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  title: string;
  children: React.ReactNode;
}) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  if (!mounted) return null;
  // NoticeArea riêng nằm ngoài <dialog> để thông báo "Đã gửi" vẫn hiện sau khi hộp đóng.
  return createPortal(
    <NoticeArea>
      <dialog
        ref={dialogRef}
        aria-label={title}
        className="m-auto max-h-[calc(100dvh-32px)] w-[520px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[18px] bg-surface p-6 text-ink shadow-[0_12px_32px_rgba(28,42,56,.25)] backdrop:bg-[rgba(28,42,56,.45)]"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-xl font-semibold">{title}</h2>
            <button
              type="button"
              aria-label="Đóng"
              className="-m-2 flex size-11 items-center justify-center rounded-xl"
              onClick={() => dialogRef.current?.close()}
            >
              <Icon name="close" />
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </NoticeArea>,
    document.body,
  );
}

/** Mục "Báo lỗi" trong menu tài khoản của nhân viên: mở hộp báo lỗi. */
export function ReportBugButton({
  action,
  types,
}: {
  action: Action;
  types: Option[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [n, setN] = useState(0);
  return (
    <>
      <button
        type="button"
        className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-medium text-ink hover:bg-soft"
        onClick={(e) => {
          e.currentTarget.closest("details")?.removeAttribute("open");
          setN((x) => x + 1);
          ref.current?.showModal();
        }}
      >
        <span className="shrink-0 text-primary">
          <Icon name="warn" size={22} />
        </span>
        Báo lỗi, sự cố
      </button>
      <Dialog dialogRef={ref} title="Báo lỗi cho quản trị">
        <ActionForm
          key={n}
          action={action}
          notice="page"
          className="flex flex-col gap-4"
          onSuccess={() => ref.current?.close()}
        >
          <BugFields types={types} />
          <SubmitButton pendingText="Đang gửi…" className="min-h-12 w-full">
            Gửi báo lỗi
          </SubmitButton>
        </ActionForm>
      </Dialog>
    </>
  );
}

/**
 * Thẻ mời góp ý ở góc dưới màn: không che việc đang làm, không tự bật hộp thoại.
 * "Góp ý" mở form; "Để sau" hẹn lại vài ngày.
 */
export function SurveyNudge(props: {
  /** Đến lịch mời góp ý thì hiện thẻ; không thì chỉ giữ chỗ cho thông báo. */
  due: boolean;
  survey: Survey;
  action: Action;
  snooze: () => Promise<ActionState>;
}) {
  return (
    <NoticeArea>
      <Nudge {...props} />
    </NoticeArea>
  );
}

function Nudge({
  due,
  survey,
  action,
  snooze,
}: {
  due: boolean;
  survey: Survey;
  action: Action;
  snooze: () => Promise<ActionState>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [hidden, setHidden] = useState(false);
  const [pending, start] = useTransition();
  const notice = useNotice();
  return (
    <>
      {due && !hidden && (
        <aside
          aria-label="Mời góp ý về app"
          className="card fixed right-4 bottom-4 z-30 flex w-[340px] max-w-[calc(100vw-32px)] flex-col gap-3 p-4 shadow-[0_12px_32px_rgba(28,42,56,.2)] print:hidden"
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden
              className="text-[28px] leading-none text-[#f5a623]"
            >
              ★
            </span>
            <span className="flex flex-col">
              <b className="text-base">Dành 30 giây góp ý về app?</b>
              <span className="meta">
                Giúp đội làm app sửa đúng chỗ còn bất tiện.
              </span>
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-pri min-h-11 flex-1"
              onClick={() => ref.current?.showModal()}
            >
              Góp ý
            </button>
            <button
              type="button"
              className="btn btn-ghost min-h-11"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await snooze();
                  if (r?.ok) setHidden(true);
                  if (r) notice?.(r);
                })
              }
            >
              Để sau
            </button>
          </div>
        </aside>
      )}
      <Dialog dialogRef={ref} title="Góp ý về app">
        <ActionForm
          action={action}
          notice="page"
          className="flex flex-col gap-4"
          onSuccess={() => {
            ref.current?.close();
            setHidden(true);
          }}
        >
          <SurveyFields survey={survey} />
          <SubmitButton pendingText="Đang gửi…" className="min-h-12 w-full">
            Gửi góp ý
          </SubmitButton>
        </ActionForm>
      </Dialog>
    </>
  );
}
