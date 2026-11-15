"use client";

// Ô "Bệnh nhân" của màn nhận bệnh nhân, theo HMMS: tìm theo PID hoặc nhãn (gõ hoặc quét mã vạch),
// chọn người cũ thì điền sẵn PID, giới tính, ngày sinh. Chưa có API HIS nên chỉ tìm trong dữ liệu của hệ thống này,
// người mới thì điều dưỡng nhập tay.

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { searchPatientsAction } from "./actions";
import type { PatientHit } from "@/server/admissions";

const PID_RE = /^[A-Z0-9]{4,20}$/;
const GENDERS = [
  { value: "NAM", label: "Nam" },
  { value: "NU", label: "Nữ" },
] as const;

export function PatientFields({ suggestedLabel, today }: { suggestedLabel: string; today: string }) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PatientHit[]>([]);
  // Câu tìm đã cho ra danh sách đang hiện. Máy quét gõ xong Enter ngay, lúc đó danh sách có thể còn của câu cũ.
  const [hitsFor, setHitsFor] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [label, setLabel] = useState(suggestedLabel);
  const [pid, setPid] = useState("");
  const [gender, setGender] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [, startTransition] = useTransition();
  const seq = useRef(0);
  const genderRef = useRef<HTMLInputElement>(null);

  async function run(q: string) {
    const n = ++seq.current;
    const res = q.trim().length >= 2 ? await searchPatientsAction(q) : [];
    if (n === seq.current) {
      setHits(res);
      setHitsFor(q);
      setActive(0);
    }
    return res;
  }

  // Gõ tay: đợi 250ms rồi mới tìm. Máy quét gõ rất nhanh rồi Enter, xử lý ở onKeyDown.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => startTransition(() => void run(query)), 250);
    return () => clearTimeout(t);
  }, [query, open]);

  function pick(h: PatientHit) {
    if (h.roomCode) return;
    setPicked(h.pid);
    setLabel(h.label);
    setPid(h.pid);
    setGender(h.gender);
    setBirthDate(h.birthDate);
    setQuery(`${h.pid} · ${h.label}`);
    setOpen(false);
  }

  function newPatient(code: string) {
    setPicked(null);
    setPid(code);
    setGender("");
    setBirthDate("");
    setLabel(suggestedLabel);
    setOpen(false);
    genderRef.current?.focus();
  }

  async function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.max(0, Math.min(hits.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
      return;
    }
    if (e.key === "Escape") return setOpen(false);
    if (e.key !== "Enter") return;
    // Enter trong ô tìm không gửi form.
    e.preventDefault();
    const code = query.replace(/\s+/g, "").toUpperCase();
    const fresh = hitsFor === query;
    const res = fresh ? hits : await run(query);
    const exact = res.find((h) => h.pid === code);
    if (exact) return exact.roomCode ? setOpen(true) : pick(exact);
    // Chỉ lấy dòng đang trỏ khi danh sách đúng là của câu đang gõ và người dùng đã thấy nó.
    if (fresh && open && res[active]) return pick(res[active]);
    if (PID_RE.test(code)) return newPatient(code);
    setOpen(true);
  }

  const code = query.replace(/\s+/g, "").toUpperCase();
  const showNew = PID_RE.test(code) && !hits.some((h) => h.pid === code);

  return (
    <div className="grid max-w-[720px] gap-4 sm:grid-cols-2">
      <div className="relative flex flex-col gap-1.5 text-[15px] font-semibold sm:col-span-2">
        <label htmlFor={`${listId}-q`}>Bệnh nhân</label>
        <input
          id={`${listId}-q`}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && hits[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => query && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
          placeholder="Tìm theo PID hoặc nhãn, hoặc quét mã vạch"
          className="inp font-normal"
        />
        <span className="meta font-normal">
          {picked ? "Đã điền sẵn từ lượt nằm viện trước, sửa được nếu sai" : "Người mới: gõ hoặc quét PID rồi Enter, sau đó nhập giới tính và ngày sinh"}
        </span>
        {open && (hits.length > 0 || showNew) && (
          <ul id={listId} role="listbox" className="absolute top-[88px] right-0 left-0 z-20 overflow-hidden rounded-xl border border-line bg-surface font-normal shadow-lg">
            {hits.map((h, i) => (
              <li
                key={h.pid}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={!!h.roomCode}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(h);
                }}
                className={`flex min-h-12 cursor-pointer flex-wrap items-center gap-x-3 px-4 py-2 ${i === active ? "bg-primary-soft" : ""} ${h.roomCode ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <span className="num font-semibold">{h.pid}</span>
                <span>{h.label}</span>
                <span className="meta num">
                  {h.gender === "NU" ? "Nữ" : "Nam"} · {h.birthDate.split("-").reverse().join("/")}
                </span>
                {h.roomCode && <span className="pill pill-warn ml-auto">Đang nằm {h.roomCode}</span>}
              </li>
            ))}
            {showNew && (
              <li
                role="option"
                aria-selected={false}
                onMouseDown={(e) => {
                  e.preventDefault();
                  newPatient(code);
                }}
                className="flex min-h-12 cursor-pointer items-center px-4 py-2 text-primary"
              >
                + Người mới với PID {code}
              </li>
            )}
          </ul>
        )}
      </div>

      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        PID
        <input
          name="pid"
          value={pid}
          onChange={(e) => setPid(e.target.value.toUpperCase())}
          required
          pattern="[A-Z0-9]{4,20}"
          title="PID gồm 4–20 chữ hoặc số"
          inputMode="text"
          className="inp num font-normal"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        Nhãn bệnh nhân
        <input
          name="label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          required
          pattern="Bệnh nhân [A-Z]{1,3}"
          title='Dạng "Bệnh nhân A"'
          className="inp num font-normal"
        />
      </label>
      <fieldset className="flex flex-col gap-1.5 text-[15px] font-semibold">
        <legend className="mb-1.5">Giới tính</legend>
        <div className="flex gap-2">
          {GENDERS.map((g, i) => (
            <label key={g.value} className="chip min-w-24 justify-center">
              <input
                ref={i === 0 ? genderRef : undefined}
                type="radio"
                name="gender"
                value={g.value}
                checked={gender === g.value}
                onChange={() => setGender(g.value)}
                required
                className="sr-only"
              />
              {g.label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        Ngày sinh
        <input
          type="date"
          name="birthDate"
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
          required
          min={`${Number(today.slice(0, 4)) - 120}${today.slice(4)}`}
          max={today}
          className="inp num font-normal"
        />
      </label>
      <p className="meta font-normal sm:col-span-2">Nhãn vẫn dùng dạng &quot;Bệnh nhân A&quot;, không nhập họ tên. PID, giới tính, ngày sinh nhập theo hồ sơ.</p>
    </div>
  );
}
