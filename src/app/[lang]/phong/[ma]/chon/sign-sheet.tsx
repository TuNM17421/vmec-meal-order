"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useExtracted } from "next-intl";
import { Seg } from "@/app/[lang]/_components/seg";
import { Icon } from "@/app/[lang]/_components/icons";

// Khung ký (cùng số với src/server/signature.ts). Nét ký là chuỗi "M x,y L x,y…" theo khung này, gửi thẳng lên máy chủ.
const W = 350;
const H = 132;
const MAX = 48_000;

export type Signer = "PATIENT" | "FAMILY";

/**
 * BN-03c: tấm ký xác nhận khi người bệnh, người nhà tự đặt suất khách (tính phí).
 * Tóm tắt món, tổng tiền cộng viện phí, ai đặt, khung ký bằng ngón tay. "Ký và đặt" chỉ bật sau khi đã có nét ký.
 * Trên 10 suất khách thì nhắc kiểm tra số lượng ngay trong tấm này (gộp BN-03b).
 */
export function SignSheet(props: {
  open: boolean;
  title: string;
  patientLine: string | null;
  guests: { name: string; qty: number }[];
  total: string;
  cutoff: string;
  many: boolean;
  pending: boolean;
  onClose: () => void;
  onSign: (signer: Signer, path: string) => void;
}) {
  const t = useExtracted();
  const ref = useRef<HTMLDialogElement>(null);
  const [signer, setSigner] = useState<Signer>("FAMILY");
  const [path, setPath] = useState("");
  const drawing = useRef(false);
  const last = useRef<[number, number] | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);

  const point = (e: ReactPointerEvent<SVGSVGElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(W, Math.max(0, ((e.clientX - r.left) / r.width) * W));
    const y = Math.min(H, Math.max(0, ((e.clientY - r.top) / r.height) * H));
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  };
  const fmt = ([x, y]: [number, number]) => `${x},${y}`;

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (path.length > MAX) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = point(e);
    last.current = p;
    setPath((s) => `${s ? `${s} ` : ""}M${fmt(p)}`);
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!drawing.current || !last.current) return;
    const p = point(e);
    // Bỏ điểm quá sát điểm trước để nét ký gọn (dưới 50KB).
    if (Math.hypot(p[0] - last.current[0], p[1] - last.current[1]) < 1.5) return;
    last.current = p;
    setPath((s) => (s.length > MAX ? s : `${s} L${fmt(p)}`));
  };
  const up = () => {
    drawing.current = false;
    last.current = null;
  };
  // Cần ít nhất vài đoạn nét mới coi là đã ký (chạm một chấm không tính).
  const signed = (path.match(/L/g)?.length ?? 0) >= 3;

  return (
    <dialog
      ref={ref}
      aria-label={t("Ký xác nhận suất khách")}
      onClose={props.onClose}
      onCancel={props.onClose}
      className="mx-auto mt-auto mb-0 max-h-[95dvh] w-full max-w-[480px] overflow-y-auto rounded-t-[20px] bg-surface p-5 pb-6 text-ink backdrop:bg-[rgba(28,42,56,.45)]"
    >
      <div className="flex flex-col gap-3">
        <span aria-hidden className="h-[5px] w-11 self-center rounded bg-line" />
        <h2 className="text-xl font-semibold">{props.title}</h2>
        <div className="card px-4 py-0.5">
          {props.patientLine && (
            <div className="flex items-center justify-between gap-3 border-b border-line py-2.5">
              <span className="truncate text-base">{t("Người bệnh · {dish}", { dish: props.patientLine })}</span>
            </div>
          )}
          {props.guests.map((g) => (
            <div key={g.name} className="flex items-center justify-between gap-3 border-b border-line py-2.5">
              <span className="truncate text-base">{t("Khách · {dish}", { dish: g.name })}</span>
              <b className="num text-base">× {g.qty}</b>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-sm text-muted">{t("Suất khách cộng viện phí")}</span>
            <b className="num shrink-0 text-lg whitespace-nowrap">{props.total}</b>
          </div>
        </div>
        {props.many && (
          <p className="flex items-center gap-2 text-[15px] font-semibold text-d-dtd">
            <Icon name="warn" size={20} />
            {t("Trên 10 suất khách, kiểm tra lại số lượng trước khi ký")}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <span className="text-[15px] font-semibold" id="ai-dat">
            {t("Ai đặt?")}
          </span>
          <Seg role="radiogroup" aria-labelledby="ai-dat" className="grid grid-cols-2 gap-1 rounded-[14px] bg-soft p-1">
            {(["PATIENT", "FAMILY"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={signer === s}
                onClick={() => setSigner(s)}
                className={`min-h-12 rounded-[11px] text-[15px] font-semibold ${signer === s ? "bg-surface text-ink shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"}`}
              >
                {s === "PATIENT" ? t("Người bệnh") : t("Người nhà")}
              </button>
            ))}
          </Seg>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-[15px] font-semibold">{t("Ký vào ô dưới")}</span>
          <div className="relative h-[132px] rounded-[14px] border-2 border-dashed border-[#9AA8B6] bg-[#FAFCFE]">
            <span aria-hidden className="absolute right-[18px] bottom-[30px] left-[18px] border-b-[1.5px] border-line" />
            {!path && <span className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-[13px] text-muted">{t("Dùng ngón tay ký trong khung")}</span>}
            <svg
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={signed ? t("Đã ký") : t("Ô ký tên")}
              className="absolute inset-0 size-full cursor-crosshair touch-none"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            >
              {path && <path d={path} fill="none" stroke="#1C2A38" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
            </svg>
            {path && (
              <button type="button" onClick={() => setPath("")} className="absolute top-2 right-2 min-h-9 rounded-[10px] border-[1.5px] border-line bg-surface px-3 text-sm font-semibold">
                {t("Ký lại")}
              </button>
            )}
          </div>
        </div>
        <span className="text-sm text-muted">{t("Sau {at} không hủy được suất khách, vẫn tính phí.", { at: props.cutoff })}</span>
        <button type="button" className="btn btn-pri min-h-14 w-full" disabled={!signed || props.pending} onClick={() => props.onSign(signer, path)}>
          {props.pending ? t("Đang lưu…") : t("Ký và đặt")}
        </button>
        <button type="button" className="btn btn-ghost w-full" onClick={props.onClose}>
          {t("Sửa lại")}
        </button>
      </div>
    </dialog>
  );
}
