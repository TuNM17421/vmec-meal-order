"use client";

import Link from "next/link";
import { startTransition, useActionState, useRef, useState } from "react";
import type { Meal } from "@prisma/client";
import { importMenuAction, type ImportState } from "../actions";

const MEALS: { meal: Meal; label: string }[] = [
  { meal: "SANG", label: "Sáng" },
  { meal: "TRUA", label: "Trưa" },
  { meal: "TOI", label: "Tối" },
];
const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

function dayLabel(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${WEEKDAY[d.getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function Step({ n, label, state }: { n: number; label: string; state: "done" | "cur" | "todo" }) {
  const dot = { done: "bg-primary text-white", cur: "bg-ink text-white", todo: "bg-soft text-muted" }[state];
  return (
    <span className={`flex items-center gap-2 text-[15px] font-semibold ${state === "todo" ? "text-muted" : "text-ink"}`}>
      <span className={`flex size-7 items-center justify-center rounded-full text-sm ${dot}`}>{n}</span>
      {label}
    </span>
  );
}

/** Đăng thực đơn từ Excel: 1 tải file, 2 kiểm tra (xem trước), 3 đăng. */
export function ImportPanel({ templateHref }: { templateHref: string }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(importMenuAction, null);
  const formRef = useRef<HTMLFormElement>(null);
  // Chọn file khác thì kết quả kiểm tra cũ không còn đúng: ẩn đi cho tới khi kiểm tra lại.
  const [stale, setStale] = useState(false);
  const shown = stale ? null : state;
  const plan = shown?.plan;
  const checked = !!plan && !shown?.rows?.length && !shown?.published;
  const step = shown?.published ? 3 : checked ? 2 : 1;

  function submit(intent: "check" | "publish") {
    const form = formRef.current;
    if (!form || pending) return;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    data.set("intent", intent);
    setStale(false);
    startTransition(() => action(data));
  }

  const days = plan ? [...new Set(plan.slots.map((s) => s.serviceDate))].sort() : [];
  const missingDishes = [...new Set((shown?.rows ?? []).map((r) => /Chưa có món "(.+)"/.exec(r.message)?.[1]).filter(Boolean))];

  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Đăng thực đơn từ Excel</h2>
        <div className="flex flex-wrap items-center gap-5">
          <Step n={1} label="Tải file" state={step > 1 ? "done" : "cur"} />
          <Step n={2} label="Kiểm tra" state={step > 2 ? "done" : step === 2 ? "cur" : "todo"} />
          <Step n={3} label="Đăng" state={step === 3 ? "done" : "todo"} />
        </div>
      </div>
      <p className="mt-2 text-sm text-muted">
        Ba cột Ngày, Bữa, Món, mỗi dòng một món. Bữa có trong file được thay bằng đúng danh sách trong file.{" "}
        <a href={templateHref} className="font-medium text-primary underline-offset-4 hover:underline">
          Tải file mẫu tuần này
        </a>
      </p>

      <form
        ref={formRef}
        className="mt-3 flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit("check");
        }}
      >
        <input
          type="file"
          name="file"
          required
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="text-[15px] file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-line file:bg-surface file:px-4 file:font-semibold"
          onChange={() => setStale(true)}
        />
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-lg border border-line bg-surface px-4 text-[15px] font-semibold hover:bg-soft disabled:opacity-50"
        >
          {pending ? "Đang xử lý…" : "Kiểm tra file"}
        </button>
        {checked && (
          <button
            type="button"
            disabled={pending}
            onClick={() => submit("publish")}
            className="min-h-14 rounded-lg bg-primary px-6 text-base font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
          >
            Đăng thực đơn
          </button>
        )}
      </form>

      {shown && (
        <div role={shown.ok ? "status" : "alert"} className={`mt-3 text-[15px] ${shown.ok ? "text-ok" : "text-danger"}`}>
          <p className="font-semibold">{shown.message}</p>
          {shown.rows && shown.rows.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {shown.rows.slice(0, 30).map((r, i) => (
                <li key={i}>
                  {r.row > 0 ? `Dòng ${r.row}: ` : ""}
                  {r.message}
                </li>
              ))}
            </ul>
          )}
          {missingDishes.length > 0 && (
            <p className="mt-2 flex flex-wrap gap-2">
              {missingDishes.map((name) => (
                <Link
                  key={name}
                  href={`/bep/mon?ten=${encodeURIComponent(name!)}`}
                  className="inline-flex min-h-11 items-center rounded-lg border border-danger bg-surface px-4 font-semibold text-danger"
                >
                  Thêm “{name}” vào danh mục
                </Link>
              ))}
            </p>
          )}
        </div>
      )}

      {plan && !shown?.published && plan.slots.length > 0 && (
        <div className="mt-4">
          <p className="text-[15px]">
            <b>{shown?.fileName}</b>
            <span className="text-muted">
              {" "}
              · thêm {plan.added} món, bỏ {plan.removed} món
              {plan.affectedOrders > 0 && `, ${plan.affectedOrders} phiếu phải chọn lại`}
            </span>
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-separate border-spacing-y-1.5 text-[15px]">
              <thead>
                <tr className="text-left text-[13px] text-muted">
                  <th className="px-3 font-semibold">Ngày</th>
                  {MEALS.map((m) => (
                    <th key={m.meal} className="px-3 font-semibold">
                      {m.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {days.map((day) => (
                  <tr key={day}>
                    <td className="rounded-l-xl border-y border-l border-line bg-ground px-3 py-2 align-top font-semibold">{dayLabel(day)}</td>
                    {MEALS.map((m, i) => {
                      const slot = plan.slots.find((s) => s.serviceDate === day && s.meal === m.meal);
                      const changed = slot && (slot.removed.some((r) => r.orders.length) || slot.overLimit);
                      return (
                        <td
                          key={m.meal}
                          className={`border-y border-line px-3 py-2 align-top ${i === 2 ? "rounded-r-xl border-r" : ""} ${
                            changed ? "bg-warn-soft" : "bg-ground"
                          }`}
                        >
                          {!slot && <span className="text-muted">Giữ nguyên</span>}
                          {slot?.dishes.map((d) => (
                            <div key={d.dishId}>
                              {d.name}
                              {d.isNew && <span className="ml-1.5 rounded bg-primary-soft px-1.5 text-xs font-semibold text-primary">Mới</span>}
                            </div>
                          ))}
                          {slot?.removed.map((r) => (
                            <div key={r.dishId} className="text-muted">
                              <s>{r.name}</s>
                              {r.orders.length > 0 && (
                                <span className="ml-1.5 rounded bg-warn-soft px-1.5 text-xs font-semibold text-warn">
                                  {r.orders.length} phiếu chọn lại
                                </span>
                              )}
                            </div>
                          ))}
                          {slot?.overLimit && (
                            <div className="mt-1 text-xs font-semibold text-warn">Nhiều món hơn thường lệ</div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
