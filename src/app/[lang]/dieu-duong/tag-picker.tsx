"use client";

// Chọn kiêng khem bằng chip. Khi bật AI (có khóa API và công tắc "Dùng AI gợi ý" ở Cấu hình), có thêm ô "Ghi chú ăn uống" để AI gợi ý nhãn:
// AI chỉ tích sẵn chip, điều dưỡng xem lại rồi bấm Lưu. Ô ghi chú không có name nên không được lưu cùng form.

import { useEffect, useRef, useState, useTransition } from "react";
import { Icon } from "@/app/[lang]/_components/icons";
import { suggestTagsAction } from "./actions";

type Tag = { code: string; label: string };

export function TagPicker({ tags, checked = [], ai = false }: { tags: Tag[]; checked?: string[]; ai?: boolean }) {
  const [on, setOn] = useState<string[]>(checked);
  const [note, setNote] = useState("");
  const [hint, setHint] = useState<{ text: string; unsure: boolean; codes: string[] } | null>(null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  const applied = useRef(0);

  // Sau khi AI tích chip, báo cho form biết có thay đổi (nút "Lưu" chỉ bật khi form khác lúc đầu).
  useEffect(() => {
    if (applied.current) ref.current?.closest("form")?.dispatchEvent(new Event("change", { bubbles: true }));
  }, [on]);

  const ask = () =>
    start(async () => {
      const r = await suggestTagsAction(note);
      if (!r.ok) {
        setHint({ text: r.message, unsure: true, codes: [] });
        return;
      }
      applied.current++;
      setOn((cur) => [...new Set([...cur, ...r.codes])]);
      const names = r.codes.map((c) => tags.find((t) => t.code === c)?.label ?? c);
      setHint({ text: `${names.length ? `Đã tích: ${names.join(", ")}.` : "Không thấy nhãn nào cần tích."} ${r.reason}`, unsure: r.unsure, codes: r.codes });
    });

  return (
    <div ref={ref} className="flex flex-col gap-3">
      {ai && (
        <div className="flex flex-col gap-2">
          <label htmlFor="f-ghi-chu-an" className="text-[15px] font-semibold">
            Ghi chú ăn uống <span className="font-normal text-muted">(không bắt buộc, không lưu lại)</span>
          </label>
          <div className="flex flex-wrap items-start gap-2">
            <textarea
              id="f-ghi-chu-an"
              value={note}
              maxLength={300}
              rows={2}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Vd. không ăn bò, bớt mặn"
              className="inp min-h-12 min-w-0 flex-1 resize-y py-2.5 font-normal"
            />
            <button type="button" onClick={ask} disabled={pending || !note.trim()} className="btn btn-ghost min-h-12 shrink-0">
              <Icon name="sparkle" size={18} />
              {pending ? "Đang gợi ý…" : "Gợi ý nhãn"}
            </button>
          </div>
          {hint && (
            <p role="status" className={`flex items-start gap-1.5 text-sm ${hint.unsure ? "font-semibold text-d-dtd" : "text-muted"}`}>
              {hint.unsure && <Icon name="warn" size={16} className="mt-0.5 shrink-0" />}
              <span>
                {hint.unsure && "AI không chắc, xem lại. "}
                {hint.text} Gợi ý từ AI, kiểm tra trước khi lưu.
              </span>
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {tags.map((t) => (
          <label key={t.code} className={`chip chip-danger ${hint?.codes.includes(t.code) && on.includes(t.code) ? "ring-2 ring-d-dtd/40" : ""}`}>
            <input
              type="checkbox"
              name="restrictions"
              value={t.code}
              checked={on.includes(t.code)}
              onChange={(e) => setOn((cur) => (e.target.checked ? [...cur, t.code] : cur.filter((c) => c !== t.code)))}
              className="sr-only"
            />
            {t.label}
          </label>
        ))}
      </div>
    </div>
  );
}
