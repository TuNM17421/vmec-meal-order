"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { TIER_LABEL } from "@/app/[lang]/_components/dept";
import { Icon } from "@/app/[lang]/_components/icons";
import { rotateQrAction } from "../actions";

type Room = { id: number; code: string; tier: "THUONG" | "VVIP" | "TONG_THONG"; active: boolean; occupied: boolean; printedAt: string | null };

const dm = (iso: string) => {
  // Giờ Việt Nam: cộng 7 tiếng rồi lấy ngày.
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}`;
};

/** Danh sách phòng có ô chọn để in tờ QR. Mặc định chọn sẵn các phòng chưa in. */
export function RoomPicker({ rooms, khoa }: { rooms: Room[]; khoa: number }) {
  const [picked, setPicked] = useState<Set<number>>(() => new Set(rooms.filter((r) => !r.printedAt && r.active).map((r) => r.id)));
  const toggle = (id: number) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const usable = rooms.filter((r) => r.active);
  const all = picked.size === usable.length && usable.length > 0;
  const ids = rooms.filter((r) => picked.has(r.id)).map((r) => r.id);
  return (
    <div className="flex flex-col gap-3">
      {/* Ghim thanh chọn và nút In ở đầu danh sách khi cuộn. */}
      <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-2.5 bg-ground/95 px-1 py-2 backdrop-blur">
        <button type="button" className="chip min-h-11" aria-pressed={all} onClick={() => setPicked(all ? new Set() : new Set(usable.map((r) => r.id)))}>
          {all ? "Bỏ chọn tất cả" : "Chọn tất cả"}
        </button>
        <span className="meta">
          Đã chọn <b className="num text-ink">{ids.length}</b>/{usable.length} phòng
        </span>
        {ids.length > 0 ? (
          <Link href={`/quan-tri/phong/in?ids=${ids.join(",")}`} className="btn btn-pri ml-auto min-h-12 no-underline">
            <Icon name="print" size={22} />
            In {ids.length} phòng · {ids.length} tờ
          </Link>
        ) : (
          <span className="btn btn-pri ml-auto min-h-12" aria-disabled="true">
            <Icon name="print" size={22} />
            Chọn phòng để in
          </span>
        )}
      </div>
      <div className="card px-4 py-1">
        {rooms.map((r) => (
          <div key={r.id} className={`grid min-h-16 grid-cols-[44px_auto_minmax(0,1fr)_auto_auto_auto] items-center gap-3 border-b border-line last:border-0 ${r.active ? "" : "opacity-60"}`}>
            <label className="flex size-11 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                checked={picked.has(r.id)}
                disabled={!r.active}
                onChange={() => toggle(r.id)}
                aria-label={`Chọn phòng ${r.code}`}
                className="size-[22px] accent-primary"
              />
            </label>
            <b className="num text-xl">{r.code}</b>
            <span className="meta truncate">
              {r.tier !== "THUONG" && <b className="text-ink">{TIER_LABEL[r.tier]} · </b>}
              {!r.active ? "Ngừng dùng" : r.occupied ? "Có bệnh nhân" : "Trống"}
            </span>
            <span className={`text-sm whitespace-nowrap ${r.printedAt || !r.active ? "text-muted" : "font-semibold text-d-dtd"}`}>{r.printedAt ? `In ${dm(r.printedAt)}` : "Chưa in"}</span>
            <Link href={`/quan-tri/phong?khoa=${khoa}&sua-phong=${r.id}`} className="btn btn-ghost btn-sm no-underline">
              Sửa
            </Link>
            <ActionForm
              action={rotateQrAction}
              notice="page"
              confirm={{
                title: `Đổi mã QR phòng ${r.code}?`,
                body: <p className="text-[15px]">Dùng khi tờ QR bị mất hoặc bị chụp lan ra ngoài. Tờ đang dán hết dùng được ngay, người nhà đang mở trang phải quét tờ mới và nhập lại mã 4 số.</p>,
                confirmLabel: "Đổi mã QR",
                note: "Nhớ in và dán tờ mới ngay sau khi đổi.",
              }}
            >
              <input type="hidden" name="roomId" value={r.id} />
              <SubmitButton variant="secondary" className="btn-sm" pendingText="Đang đổi…">
                Đổi mã
              </SubmitButton>
            </ActionForm>
          </div>
        ))}
        {!rooms.length && <p className="meta py-6 text-center">Khoa chưa có phòng nào</p>}
      </div>
    </div>
  );
}
