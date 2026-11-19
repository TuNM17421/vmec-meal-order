"use client";

import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { usePath } from "@/app/[lang]/_components/use-path";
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
import { useExtracted, useLocale } from "next-intl";
import { tr } from "@/i18n/server-text";
import { useOnline } from "./sync-status";

type Action = (s: ActionState, f: FormData) => Promise<ActionState>;

function useStarText() {
  const t = useExtracted();
  return ["", t("Rất khó dùng"), t("Khó dùng"), t("Tạm được"), t("Dễ dùng"), t("Rất dễ dùng")];
}
const COMMENT_MAX = 500;

const noop = () => () => {};

/** Màn đang mở và thiết bị, gửi kèm để quản trị tìm lại lỗi. Không chứa thông tin người bệnh. */
function ContextFields() {
  const path = usePath();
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
  const locale = useLocale();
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
            {tr(locale, o.label)}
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
  const t = useExtracted();
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[15px] font-semibold">
        {label}
        {optional && (
          <span className="font-normal text-muted"> ({t("không bắt buộc")})</span>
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
        {t("Không ghi họ tên, số điện thoại hay bệnh của người bệnh.")}
      </span>
    </label>
  );
}

/** Các ô của form báo lỗi. */
export function BugFields({ types }: { types: Option[] }) {
  const t = useExtracted();
  return (
    <>
      <ContextFields />
      <Choices
        name="choice"
        options={types}
        required
        legend={t("Chuyện gì xảy ra?")}
      />
      <Comment
        label={t("Mô tả thêm")}
        placeholder={t("Ví dụ: bấm Lưu ở phòng 501 thì báo lỗi, đã thử 2 lần")}
      />
    </>
  );
}

/** Các ô của form khảo sát: số sao, 1 câu chọn, 1 ô viết không bắt buộc. */
export function SurveyFields({ survey }: { survey: Survey }) {
  const t = useExtracted();
  const locale = useLocale();
  const STAR_TEXT = useStarText();
  return (
    <>
      <ContextFields />
      <fieldset className="flex flex-col items-center gap-1.5">
        <legend className="mb-2 w-full text-center text-[15px] font-semibold">
          {t("Bạn thấy app dùng thế nào?")}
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
                {t("{n, plural, other {# sao}}", { n: s })}, {STAR_TEXT[s]}
              </span>
            </label>
          ))}
        </div>
        <span className="meta">{t("1 sao: rất khó dùng · 5 sao: rất dễ dùng")}</span>
        <FieldMessage name="stars" />
      </fieldset>
      <Choices
        name="choice"
        options={survey.options}
        legend={tr(locale, survey.question)}
      />
      <Comment label={tr(locale, survey.textLabel)} placeholder={tr(locale, survey.placeholder)} />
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
  const t = useExtracted();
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
              aria-label={t("Đóng")}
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
/** Mất mạng vẫn mở được hộp để ghi lại, nhưng phải chờ có mạng mới gửi. */
function OfflineNote() {
  const t = useExtracted();
  const online = useOnline();
  if (online) return null;
  return (
    <p role="status" className="flex items-center gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-[15px] font-semibold text-danger">
      <Icon name="wifiOff" size={20} />
      {t("Cần có mạng để gửi")}
    </p>
  );
}

export function ReportBugButton({
  action,
  types,
  compact,
}: {
  action: Action;
  types: Option[];
  /** Thanh trên màn tập trung (máy tính bảng): chỉ còn biểu tượng, ô 48px như các nút khác. */
  compact?: boolean;
}) {
  const t = useExtracted();
  const ref = useRef<HTMLDialogElement>(null);
  const [n, setN] = useState(0);
  return (
    <>
      {/* Thanh trên, giữa trạng thái đồng bộ và tài khoản. Màn hẹp chỉ còn biểu tượng, vùng bấm vẫn 44px. */}
      <button
        type="button"
        aria-label={t("Báo lỗi, sự cố")}
        className={
          compact
            ? "flex size-12 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-line bg-surface text-warn hover:bg-warn-soft"
            : "flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-line bg-surface px-2.5 text-[15px] font-semibold whitespace-nowrap text-warn hover:bg-warn-soft min-[1000px]:h-10 min-[1000px]:px-3.5"
        }
        onClick={() => {
          setN((x) => x + 1);
          ref.current?.showModal();
        }}
      >
        <Icon name="warn" size={20} />
        {!compact && <span className="hidden min-[1000px]:inline">{t("Báo sự cố")}</span>}
      </button>
      <Dialog dialogRef={ref} title={t("Báo lỗi cho quản trị")}>
        <ActionForm
          key={n}
          action={action}
          notice="page"
          className="flex flex-col gap-4"
          onSuccess={() => ref.current?.close()}
        >
          <BugFields types={types} />
          <OfflineNote />
          <SubmitButton pendingText={t("Đang gửi…")} className="min-h-12 w-full">
            {t("Gửi báo lỗi")}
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
  const t = useExtracted();
  const ref = useRef<HTMLDialogElement>(null);
  const [hidden, setHidden] = useState(false);
  const [pending, start] = useTransition();
  const notice = useNotice();
  return (
    <>
      {due && !hidden && (
        <aside
          aria-label={t("Mời góp ý về app")}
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
              <b className="text-base">{t("Dành 30 giây góp ý về app?")}</b>
              <span className="meta">
                {t("Giúp đội làm app sửa đúng chỗ còn bất tiện.")}
              </span>
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-pri min-h-11 flex-1"
              onClick={() => ref.current?.showModal()}
            >
              {t("Góp ý")}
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
              {t("Để sau")}
            </button>
          </div>
        </aside>
      )}
      <Dialog dialogRef={ref} title={t("Góp ý về app")}>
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
          <SubmitButton pendingText={t("Đang gửi…")} className="min-h-12 w-full">
            {t("Gửi góp ý")}
          </SubmitButton>
        </ActionForm>
      </Dialog>
    </>
  );
}
