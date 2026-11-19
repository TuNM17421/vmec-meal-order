"use client";

// Các phần cần trạng thái ở trình duyệt của màn điều dưỡng: nút chỉ sáng khi có thay đổi,
// sửa hoặc đặt giúp phiếu, chuyển phòng, giờ ra viện.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ActionState } from "@/server/action-result";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { DeptMenu, type DeptMenuOption } from "@/app/[lang]/_components/dept-menu";
import { Icon } from "@/app/[lang]/_components/icons";
import { QrSheet } from "@/app/[lang]/_components/qr-sheet";
import { StickyBar } from "./patient-fields";
import { useExtracted } from "next-intl";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

function snapshot(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form).entries()].map(([k, v]) => [k, String(v)]));
}

/** Nút gửi chỉ sáng khi form đã khác lúc mở (ví dụ "Lưu chế độ ăn"). */
export function SubmitWhenChanged({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const start = snapshot(form);
    const check = () => setDirty(snapshot(form) !== start);
    form.addEventListener("input", check);
    form.addEventListener("change", check);
    return () => {
      form.removeEventListener("input", check);
      form.removeEventListener("change", check);
    };
  }, []);
  return (
    <span ref={ref} className="contents">
      <SubmitButton className={className} disabled={!dirty}>
        {children}
      </SubmitButton>
    </span>
  );
}

export type DishChoice = { dishId: number; name: string; kind: "MAM" | "MON"; components: string[]; standing: boolean; warn: string[]; /** Cảnh báo mức "có thể" theo gợi ý AI, bếp chưa xác nhận. */ soft?: string[] };

// Lý do lưu nguyên tiếng Việt cho bếp đọc; giao diện hiện bản dịch.
const REASONS = ["Đổi chỉ định", "BN không ăn được", "Nhầm món", "Khác"];

/**
 * DD05 "Sửa phiếu" và "Đặt giúp": chọn món suất bệnh nhân. Nút Gửi chỉ sáng khi đã đổi món;
 * bữa đã chốt thì bắt chọn lý do (không chọn sẵn).
 */
export function OrderForm(props: {
  action: Action;
  hidden: Record<string, string | number>;
  dishes: DishChoice[];
  current: number | null;
  locked: boolean;
  submitLabel: string;
  footNote: string;
}) {
  const t = useExtracted();
  const reasonText: Record<string, string> = { "Đổi chỉ định": t("Đổi chỉ định"), "BN không ăn được": t("BN không ăn được"), "Nhầm món": t("Nhầm món"), Khác: t("Khác") };
  const [dish, setDish] = useState<number | null>(props.current);
  const [reason, setReason] = useState("");
  const changed = dish !== null && dish !== props.current;
  const ready = changed && (!props.locked || !!reason);
  const hint = !changed ? (props.current ? t("Chọn món khác để gửi") : t("Chọn một món")) : props.locked && !reason ? t("Chọn lý do vì sao đổi sau giờ chốt") : props.footNote;
  return (
    <ActionForm action={props.action} notice="page" className="flex flex-1 flex-col gap-4">
      {Object.entries(props.hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2.5 text-[17px] leading-6 font-bold">{props.current ? t("Đổi suất bệnh nhân sang") : t("Suất bệnh nhân")}</legend>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {props.dishes.map((m) => (
            <label key={m.dishId} className={`opt ${m.kind === "MAM" ? "sm:col-span-3" : ""} ${m.warn.length ? "border-danger!" : ""}`}>
              <input type="radio" name="dishId" value={m.dishId} checked={dish === m.dishId} onChange={() => setDish(m.dishId)} className="sr-only" />
              <span className="radio" aria-hidden />
              <span className="flex min-w-0 flex-col">
                <span className="line-clamp-2">
                  {m.name}
                  {m.standing && <span className="meta font-normal"> · {t("gọi thay suất cơm")}</span>}
                  {m.dishId === props.current && <span className="meta font-normal"> · {t("đang chọn")}</span>}
                </span>
                {m.kind === "MAM" && <span className="meta">{m.components.join(" · ")}</span>}
                {m.warn.length > 0 && <span className="text-[13px] font-semibold text-danger">{m.warn.join(" · ")}</span>}
                {!!m.soft?.length && <span className="text-[13px] font-semibold text-d-dtd">{m.soft.join(" · ")} (AI gợi ý)</span>}
              </span>
            </label>
          ))}
        </div>
        {props.dishes.length === 0 && <p className="meta">{t("Bữa này chưa có thực đơn.")}</p>}
      </fieldset>
      {props.locked && (
        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-2.5 text-[17px] leading-6 font-bold">
            {t("Lý do đổi sau giờ chốt")}<span className="text-danger"> *</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <label key={r} className="chip">
                <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="sr-only" />
                {reasonText[r] ?? r}
              </label>
            ))}
          </div>
          <input name="note" maxLength={140} placeholder={t("Ghi thêm (không bắt buộc)")} className="inp inp-sm" />
        </fieldset>
      )}
      <StickyBar>
        <span className="meta">{hint}</span>
        <SubmitButton className="min-h-[60px] px-8" disabled={!ready}>
          {props.submitLabel}
        </SubmitButton>
      </StickyBar>
    </ActionForm>
  );
}

/** DD07 chuyển phòng: chọn khoa bằng ô chọn khoa chung, nút ghi luôn phòng đích và chỉ sáng khi đã chọn phòng. */
export function TransferForm(props: {
  action: Action;
  admissionId: number;
  departments: (DeptMenuOption & { href: string })[];
  deptId: number;
  rooms: { id: number; code: string }[];
  fromCode: string;
  moving: number;
}) {
  const router = useRouter();
  const t = useExtracted();
  const [to, setTo] = useState<{ id: number; code: string } | null>(null);
  return (
    <ActionForm action={props.action} notice="page" className="flex flex-1 flex-col gap-4">
      <input type="hidden" name="admissionId" value={props.admissionId} />
      <div className="flex max-w-[420px] flex-col gap-1.5">
        <span className="text-[17px] font-bold">{t("Khoa")}</span>
        <DeptMenu
          size="field"
          label={t("Chọn khoa chuyển đến")}
          value={props.deptId}
          options={props.departments}
          onPick={(id) => {
            setTo(null);
            const d = props.departments.find((x) => x.id === id);
            if (d) router.replace(d.href, { scroll: false });
          }}
        />
      </div>
      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2.5 text-[17px] leading-6 font-bold">
          {t("Chọn phòng trống")}<span className="text-danger"> *</span>
        </legend>
        {props.rooms.length ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {props.rooms.map((r) => (
              <label key={r.id} className="opt min-h-[76px] flex-col items-start gap-0.5">
                <input type="radio" name="toRoomId" value={r.id} checked={to?.id === r.id} onChange={() => setTo(r)} className="sr-only" />
                <span className="num text-xl font-semibold">{r.code}</span>
                <span className="meta">{t("Trống")}</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="meta">{t("Khoa này không còn phòng trống.")}</p>
        )}
      </fieldset>
      <section className="card flex flex-wrap items-center gap-3.5 px-[18px] py-3.5">
        <span className="num text-[26px] font-semibold">{props.fromCode}</span>
        <span className="text-primary">
          <Icon name="swap" size={28} />
        </span>
        <span className={`num text-[26px] font-semibold ${to ? "" : "text-[17px] font-normal text-muted"}`}>{to ? to.code : t("phòng mới")}</span>
        <span className="flex-1" />
        <span className="text-[17px]">
          {t.rich("<b>{n, number}</b> phiếu từ hôm nay đi theo người bệnh", { n: props.moving, b: (c) => <b className="num">{c}</b> })}
        </span>
      </section>
      <StickyBar>
        <span className="meta">{t("Mã đặt món giữ nguyên, người nhà quét QR ở phòng mới")}</span>
        <SubmitButton className="min-h-[60px] px-8" disabled={!to}>
          {to ? t("Chuyển sang {code}", { code: to.code }) : t("Chọn phòng để chuyển")}
        </SubmitButton>
      </StickyBar>
    </ActionForm>
  );
}

const TIMES = ["11:00", "13:00", "15:00", "17:00"];

/**
 * DD02: giờ ra viện không chọn sẵn vì giờ này quyết định bữa nào bị hủy.
 * Danh sách phiếu và nút hủy chỉ hiện sau khi đã chọn giờ.
 */
export function DischargeTime({ planned, children, footer }: { planned: string | null; children: ReactNode; footer: ReactNode }) {
  const [chip, setChip] = useState(planned && TIMES.includes(planned) ? planned : "");
  const [custom, setCustom] = useState(planned && !TIMES.includes(planned) ? planned : "");
  const chosen = custom || chip;
  const tx = useExtracted();
  return (
    <>
      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2.5 text-[17px] leading-6 font-bold">
          {tx("Giờ ra viện")}<span className="text-danger"> *</span>
        </legend>
        <div className="flex flex-wrap items-center gap-2">
          {TIMES.map((t) => (
            <label key={t} className="chip num">
              <input
                type="radio"
                name="time"
                value={t}
                checked={!custom && chip === t}
                onChange={() => {
                  setChip(t);
                  setCustom("");
                }}
                className="sr-only"
              />
              {t}
            </label>
          ))}
          <label className={`chip ${custom ? "on" : ""}`}>
            {tx("Giờ khác")}
            <input type="time" name="customTime" value={custom} onChange={(e) => setCustom(e.target.value)} className="num w-[110px] bg-transparent" />
          </label>
        </div>
      </fieldset>
      {chosen ? (
        <>
          <div className="flex flex-col">
            <span className="pb-1 text-[17px] font-semibold">{tx("Phiếu bị ảnh hưởng khi ra viện lúc {at}", { at: chosen })}</span>
            {children}
          </div>
          {footer}
        </>
      ) : (
        <p className="meta">{tx("Chọn giờ ra viện để xem các phiếu sẽ hủy và phiếu phải giữ.")}</p>
      )}
    </>
  );
}

/**
 * Trang in QR: chọn phòng cần in; trên màn hình chỉ hiện bản xem trước thu nhỏ của các phòng đã chọn,
 * khi in mỗi phòng một tờ A5.
 */
export function QrPicker({ rooms }: { rooms: { id: number; code: string; department: string; floor: number; svg: string }[] }) {
  const [picked, setPicked] = useState<Set<number>>(() => new Set(rooms.map((r) => r.id)));
  const all = picked.size === rooms.length;
  const shown = rooms.filter((r) => picked.has(r.id));
  const t = useExtracted();
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 print:hidden" aria-label={t("Chọn phòng cần in")}>
        <button type="button" onClick={() => setPicked(all ? new Set() : new Set(rooms.map((r) => r.id)))} className="btn btn-ghost btn-sm">
          {all ? t("Bỏ chọn tất cả") : t("Chọn tất cả")}
        </button>
        {rooms.map((r) => (
          <label key={r.id} className="chip num min-h-10 text-sm">
            <input
              type="checkbox"
              checked={picked.has(r.id)}
              onChange={() =>
                setPicked((s) => {
                  const n = new Set(s);
                  if (n.has(r.id)) n.delete(r.id);
                  else n.add(r.id);
                  return n;
                })
              }
              className="sr-only"
            />
            {r.code}
          </label>
        ))}
        <span className="meta">
          {t("In {n, plural, other {# tờ}} A5", { n: shown.length })}
        </span>
      </div>
      {shown.length === 0 && <p className="meta print:hidden">{t("Chưa chọn phòng nào.")}</p>}
      <div className="grid grid-cols-[repeat(auto-fill,180px)] gap-4 print:block">
        {shown.map((r) => (
          // Màn hình: thu nhỏ một nửa (khung 180×255); khi in: đủ khổ A5.
          <div key={r.id} className="h-[255px] w-[180px] overflow-hidden rounded-md print:h-auto print:w-auto print:overflow-visible">
            <div className="origin-top-left scale-50 print:scale-100">
              <QrSheet code={r.code} department={r.department} floor={r.floor} svg={r.svg} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
