"use client";

// DD03 nhận bệnh nhân. Một ô PID duy nhất (gõ hoặc quét, đúng 9 chữ số). Đủ 9 số thì tra HIS (hiện là HIS giả lập,
// server/his-mock.ts) lấy họ tên, giới tính, ngày sinh: họ tên và ngày sinh chỉ hiện, không sửa được; họ tên không lưu.
// Đang gõ dở (3 số trở lên) thì gợi ý PID đã từng nằm viện trong hệ thống.
// Form tự báo lỗi tiếng Việt ngay dưới ô (không dùng bóng thoại của trình duyệt).

import { Seg } from "@/app/[lang]/_components/seg";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { admitAction, lookupPatientAction, searchPatientsAction } from "./actions";
import type { HisPatient } from "@/server/his-mock";
import type { PatientHit } from "@/server/admissions";
import { useExtracted } from "next-intl";


const PID_RE = /^\d{9}$/;
const LABEL_RE = /^Bệnh nhân [A-Z]{1,3}$/;
const GENDERS = [{ value: "NAM" }, { value: "NU" }] as const;

type Errors = Partial<Record<"pid" | "label" | "gender" | "birthDate" | "dietCode", string>>;

function FieldError({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <span id={id} className="flex items-center gap-1.5 text-sm font-semibold text-danger">
      <Icon name="warn" size={16} />
      {children}
    </span>
  );
}

/** Ngày sinh "dd", "mm", "yyyy" → "yyyy-mm-dd", hoặc lý do sai. */
type BirthError = "empty" | "partial" | "invalid" | "future" | "old";

function checkBirth(d: string, m: string, y: string, today: string): { value?: string; error?: BirthError } {
  if (!d && !m && !y) return { error: "empty" };
  if (!d || !m || y.length !== 4) return { error: "partial" };
  const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const t = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso) return { error: "invalid" };
  if (iso > today) return { error: "future" };
  if (Number(y) < Number(today.slice(0, 4)) - 120) return { error: "old" };
  return { value: iso };
}

type Scanner = { stop: () => void };

export function AdmitForm(props: {
  roomId: number;
  cancelHref: string;
  suggestedLabel: string;
  today: string;
  diets: { code: string; name: string; bar: string }[];
  tags: { code: string; label: string }[];
}) {
  const { today } = props;
  const tx = useExtracted();
  const genderLabel = { NAM: tx("Nam"), NU: tx("Nữ") };
  const [pid, setPid] = useState("");
  const [hits, setHits] = useState<PatientHit[]>([]);
  // Kết quả tra HIS cho PID đủ 9 số, và lượt nằm viện cũ cùng PID trong hệ thống (để dùng lại nhãn, báo đang nằm phòng khác).
  const [his, setHis] = useState<HisPatient | null>(null);
  const [lookup, setLookup] = useState<"idle" | "loading" | "found" | "notfound">("idle");
  const [local, setLocal] = useState<PatientHit | null>(null);
  const [label, setLabel] = useState(props.suggestedLabel);
  const [gender, setGender] = useState("");
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [diet, setDiet] = useState("BT");
  const [errors, setErrors] = useState<Errors>({});
  const [scanning, setScanning] = useState(false);
  const [scanHint, setScanHint] = useState(false);
  const [, startTransition] = useTransition();
  const seq = useRef(0);
  const pidRef = useRef<HTMLInputElement>(null);
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scanner = useRef<Scanner | null>(null);

  const birthError: Record<BirthError, string> = {
    empty: tx("Chưa nhập ngày sinh"),
    partial: tx("Nhập đủ ngày, tháng và năm (4 số)"),
    invalid: tx("Ngày sinh không có thật, xem lại ngày và tháng"),
    future: tx("Ngày sinh ở tương lai"),
    old: tx("Năm sinh quá xa, xem lại năm"),
  };
  const checked = checkBirth(day, month, year, today);
  const birth = { value: checked.value, error: checked.error && birthError[checked.error] };

  useEffect(() => {
    const n = ++seq.current;
    if (PID_RE.test(pid)) {
      // Đủ 9 số: tra HIS, điền họ tên, giới tính, ngày sinh.
      setLookup("loading");
      setHits([]);
      startTransition(async () => {
        const r = await lookupPatientAction(pid);
        if (n !== seq.current) return;
        setLocal(r.local);
        setHis(r.his);
        setLookup(r.his ? "found" : "notfound");
        if (!r.his) return;
        setGender(r.his.gender);
        const [y, m, d] = r.his.birthDate.split("-");
        setYear(y ?? "");
        setMonth(m ?? "");
        setDay(d ?? "");
        // Đã từng nằm viện (và đã ra viện): dùng lại nhãn cũ.
        setLabel(r.local && !r.local.roomCode ? r.local.label : props.suggestedLabel);
        setErrors((e) => ({ ...e, pid: undefined, gender: undefined, birthDate: undefined }));
      });
      return;
    }
    setLookup("idle");
    setHis(null);
    setLocal(null);
    setDay("");
    setMonth("");
    setYear("");
    setLabel(props.suggestedLabel);
    // Gõ dở: đợi 250ms rồi gợi ý PID đã có trong hệ thống.
    const t = setTimeout(
      () =>
        startTransition(async () => {
          const res = pid.length >= 3 ? await searchPatientsAction(pid) : [];
          if (n !== seq.current) return;
          setHits(res.filter((h) => h.pid.startsWith(pid)).slice(0, 4));
        }),
      250,
    );
    return () => clearTimeout(t);
  }, [pid, props.suggestedLabel]);

  useEffect(() => () => scanner.current?.stop(), []);

  async function scan() {
    type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
    const BD = (window as unknown as { BarcodeDetector?: new (o?: object) => Detector }).BarcodeDetector;
    // Không có camera hoặc trình duyệt không đọc được mã vạch: dùng máy quét cầm tay (gõ vào ô như bàn phím).
    if (!BD || !navigator.mediaDevices?.getUserMedia) {
      setScanHint(true);
      pidRef.current?.focus();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      setScanning(true);
      const detector = new BD({ formats: ["code_128", "code_39", "ean_13", "qr_code"] });
      let alive = true;
      scanner.current = {
        stop: () => {
          alive = false;
          stream.getTracks().forEach((t) => t.stop());
          setScanning(false);
        },
      };
      requestAnimationFrame(async function loop() {
        const v = videoRef.current;
        if (!alive) return;
        if (v && v.srcObject !== stream) {
          v.srcObject = stream;
          await v.play().catch(() => {});
        }
        const found = v && v.readyState >= 2 ? await detector.detect(v).catch(() => []) : [];
        const code = found[0]?.rawValue.replace(/\D/g, "").slice(0, 9);
        if (code) {
          scanner.current?.stop();
          setPid(code);
          return;
        }
        requestAnimationFrame(loop);
      });
    } catch {
      setScanHint(true);
      pidRef.current?.focus();
    }
  }

  function validate(): boolean {
    const e: Errors = {};
    if (!pid) e.pid = tx("Chưa nhập PID");
    else if (!PID_RE.test(pid)) e.pid = tx("PID gồm đúng 9 chữ số (còn thiếu {n, plural, other {# số}})", { n: 9 - pid.length });
    else if (lookup === "loading") e.pid = tx("Đang tra cứu HIS, đợi một chút");
    else if (lookup === "notfound") e.pid = tx("Không tìm thấy PID này trên HIS");
    else if (local?.roomCode) e.pid = tx("PID này đang nằm phòng {code}", { code: local.roomCode });
    if (!LABEL_RE.test(label.trim().replace(/\s+/g, " "))) e.label = tx("Nhãn có dạng \"Bệnh nhân A\", không nhập họ tên");
    if (!gender) e.gender = tx("Chưa chọn giới tính");
    if (lookup === "found" && birth.error) e.birthDate = birth.error;
    if (!diet) e.dietCode = tx("Chưa chọn chế độ ăn");
    setErrors(e);
    const first = Object.keys(e)[0];
    if (first) document.getElementById(`f-${first}`)?.focus();
    return !first;
  }

  const clear = (k: keyof Errors) => errors[k] && setErrors((s) => ({ ...s, [k]: undefined }));
  const digits = (v: string, n: number) => v.replace(/\D/g, "").slice(0, n);
  const inv = (k: keyof Errors) => (errors[k] ? { "aria-invalid": true, "aria-describedby": `e-${k}` } : {});

  return (
    <ActionForm action={admitAction} notice="page" validate={validate} className="flex flex-1 flex-col gap-5">
      <input type="hidden" name="roomId" value={props.roomId} />
      <input type="hidden" name="birthDate" value={birth.value ?? ""} />
      {/* Khoa, phòng theo phòng đang chọn (thanh phòng ở trên). Nhãn tự đặt "Bệnh nhân A"…, PID cũ thì dùng lại nhãn cũ. */}
      <input type="hidden" name="label" value={label} />

      <div className="grid max-w-[880px] gap-4 md:grid-cols-[1.3fr_1fr]">
        <div className="relative flex min-w-0 flex-col gap-1.5 text-base font-semibold">
          <label htmlFor="f-pid">PID</label>
          {/* Nút Quét nằm trong ô: máy quét cầm tay gõ thẳng vào ô, camera là cách dự phòng. */}
          <div className="relative">
            <input
              ref={pidRef}
              id="f-pid"
              name="pid"
              value={pid}
              autoFocus
              autoComplete="off"
              inputMode="numeric"
              maxLength={9}
              placeholder={tx("9 chữ số, gõ hoặc quét mã vạch")}
              onChange={(e) => {
                // Chỉ nhận chữ số (gõ chữ hoặc dán chuỗi có chữ thì bỏ phần không phải số), tối đa 9 số.
                setPid(e.target.value.replace(/\D/g, "").slice(0, 9));
                clear("pid");
              }}
              onKeyDown={(e) => {
                // Máy quét gõ xong thì Enter: không gửi form.
                if (e.key === "Enter") e.preventDefault();
              }}
              className={`inp num pr-[108px] font-normal ${errors.pid ? "border-danger!" : ""}`}
              {...inv("pid")}
            />
            <button
              type="button"
              onClick={scan}
              aria-label={tx("Quét mã vạch vòng tay")}
              className="btn btn-ghost absolute top-1/2 right-1.5 h-11 min-h-0 -translate-y-1/2 gap-1.5 px-3 text-sm"
            >
              <Icon name="barcode" size={20} />
              {tx("Quét")}
            </button>
          </div>
          <FieldError id="e-pid">{errors.pid}</FieldError>
          {scanHint && !pid && <span className="meta font-normal">{tx("Máy này không mở được camera: đưa mã vạch vào máy quét cầm tay, PID sẽ tự vào ô.")}</span>}
          {!errors.pid && lookup === "loading" ? (
            <span className="meta flex items-center gap-1.5 font-normal" role="status">
              <Icon name="refresh" size={16} className="animate-spin motion-reduce:animate-none" />
              {tx("Đang tra cứu HIS…")}
            </span>
          ) : !errors.pid && lookup === "notfound" ? (
            <FieldError id="e-his">{tx("Không tìm thấy PID này trên HIS")}</FieldError>
          ) : !errors.pid && lookup === "found" ? (
            <span className="flex items-center gap-1.5 text-sm font-normal text-ok" role="status">
              <Icon name="check" size={16} />
              {local && !local.roomCode
                ? tx("Đã lấy thông tin từ HIS. Từng nằm viện: dùng lại nhãn {label}.", { label })
                : tx("Đã lấy thông tin từ HIS.")}
            </span>
          ) : (
            hits.length > 0 && (
              <ul className="flex flex-col overflow-hidden rounded-xl border border-line font-normal" aria-label={tx("PID đã có")}>
                {hits.map((h) => (
                  <li key={h.pid} className="border-b border-line last:border-0">
                    <button
                      type="button"
                      disabled={!!h.roomCode}
                      onClick={() => setPid(h.pid)}
                      className="flex min-h-12 w-full flex-wrap items-center gap-x-3 px-4 py-2 text-left hover:bg-soft disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="num font-semibold">{h.pid}</span>
                      <span>{h.label}</span>
                      <span className="meta num">
                        {h.gender === "NU" ? genderLabel.NU : genderLabel.NAM} · {h.birthDate.split("-").reverse().join("/")}
                      </span>
                      <span className="ml-auto text-sm font-semibold text-primary">{h.roomCode ? <span className="pill pill-warn">{tx("Đang nằm {code}", { code: h.roomCode })}</span> : tx("Dùng thông tin này")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          )}
          <FieldError id="e-label">{errors.label}</FieldError>
        </div>

        <fieldset className="flex min-w-0 flex-col gap-1.5 text-base font-semibold" {...inv("birthDate")}>
          <legend className="mb-1.5">{tx("Ngày sinh")} <span className="meta font-normal">{tx("(từ HIS)")}</span></legend>
          <div className="flex items-center gap-2">
            {(
              [
                ["f-birthDate", tx("Ngày"), "dd", day, 2, setDay, monthRef, "w-[72px]"],
                ["f-month", tx("Tháng"), "mm", month, 2, setMonth, yearRef, "w-[72px]"],
                ["f-year", tx("Năm"), "yyyy", year, 4, setYear, null, "w-[104px]"],
              ] as const
            ).map(([id, aria, ph, v, n, set, next, w], i) => (
              <span key={id} className="flex items-center gap-2">
                {i > 0 && <span className="text-xl text-muted">/</span>}
                <input
                  id={id}
                  ref={id === "f-month" ? monthRef : id === "f-year" ? yearRef : undefined}
                  aria-label={aria}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={ph}
                  value={v}
                  // Ngày sinh lấy từ HIS, không nhập tay.
                  disabled
                  onChange={(e) => {
                    const x = digits(e.target.value, n);
                    set(x);
                    clear("birthDate");
                    if (x.length === n) next?.current?.focus();
                  }}
                  className={`inp num ${w} cursor-not-allowed bg-soft px-2 text-center font-normal text-ink ${errors.birthDate ? "border-danger!" : ""}`}
                />
              </span>
            ))}
          </div>
          <FieldError id="e-birthDate">{errors.birthDate}</FieldError>
        </fieldset>

        <div className="flex min-w-0 flex-col gap-1.5 text-base font-semibold md:col-span-2">
          <label htmlFor="f-his-name">
            {tx("Họ tên")} <span className="meta font-normal">{tx("(từ HIS, chỉ để đối chiếu, không lưu)")}</span>
          </label>
          <input
            id="f-his-name"
            value={his?.name ?? ""}
            disabled
            placeholder={lookup === "loading" ? tx("Đang tra cứu…") : tx("Tự hiện khi nhập đủ 9 số PID")}
            className="inp cursor-not-allowed bg-soft font-normal text-ink"
          />
        </div>
      </div>

      <fieldset className="flex flex-col gap-1.5 text-base font-semibold" {...inv("gender")}>
        <legend className="mb-1.5">{tx("Giới tính")}</legend>
        <Seg className="flex self-start seg">
          {GENDERS.map((g, i) => (
            <label
              key={g.value}
              className={`flex min-h-12 min-w-[96px] cursor-pointer items-center justify-center rounded-ctl-in px-5 text-base has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-primary ${
                gender === g.value ? "bg-surface text-ink shadow-thumb" : "text-muted"
              }`}
            >
              <input
                id={i === 0 ? "f-gender" : undefined}
                type="radio"
                name="gender"
                value={g.value}
                checked={gender === g.value}
                onChange={() => {
                  setGender(g.value);
                  clear("gender");
                }}
                className="sr-only"
              />
              {genderLabel[g.value]}
            </label>
          ))}
        </Seg>
        <FieldError id="e-gender">{errors.gender}</FieldError>
      </fieldset>

      <fieldset className="flex flex-col gap-2.5" {...inv("dietCode")}>
        <legend className="mb-2.5 text-lg leading-6 font-bold">
          {tx("Chế độ ăn")}<span className="text-danger"> *</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {props.diets.map((d, i) => (
            <label key={d.code} className="chip min-h-[52px] text-base">
              <input
                id={i === 0 ? "f-dietCode" : undefined}
                type="radio"
                name="dietCode"
                value={d.code}
                checked={diet === d.code}
                onChange={() => {
                  setDiet(d.code);
                  clear("dietCode");
                }}
                className="sr-only"
              />
              <span aria-hidden className={`size-3 rounded-[3px] ${d.bar}`} />
              {d.name}
            </label>
          ))}
        </div>
        <FieldError id="e-dietCode">{errors.dietCode}</FieldError>
      </fieldset>
      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2.5 text-lg leading-6 font-bold">{tx("Kiêng khem, dị ứng")}</legend>
        <div className="flex flex-wrap gap-2">
          {props.tags.map((t) => (
            <label key={t.code} className="chip chip-danger min-h-[52px] text-base">
              <input type="checkbox" name="restrictions" value={t.code} className="sr-only" />
              {t.label}
            </label>
          ))}
        </div>
      </fieldset>

      <StickyBar>
        <span className="meta min-w-0 flex-1">{tx("Mã đặt món là 4 số cuối PID, hiện sau khi lưu để đưa người nhà.")}</span>
        <span className="flex gap-2.5">
          <Link href={props.cancelHref} className="btn btn-ghost min-h-[60px] px-6 no-underline">
            {tx("Hủy bỏ")}
          </Link>
          <SubmitButton className="min-h-[60px] px-8">{tx("Lưu và lấy mã")}</SubmitButton>
        </span>
      </StickyBar>

      {scanning && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/80 p-6" role="dialog" aria-label={tx("Quét mã vạch PID")}>
          <video ref={videoRef} muted playsInline className="max-h-[60vh] w-full max-w-[560px] rounded-2xl bg-black" />
          <span className="text-lg text-white">{tx("Đưa mã vạch PID vào giữa khung")}</span>
          <button type="button" onClick={() => scanner.current?.stop()} className="btn btn-ghost min-h-12 bg-surface">
            {tx("Thôi, gõ tay")}
          </button>
        </div>
      )}
    </ActionForm>
  );
}

/** Thanh nút dính đáy thẻ (thẻ là vùng cuộn), để nút Lưu luôn thấy được. Trải hết chiều ngang thẻ (data-bar, xem page.tsx). */
export function StickyBar({ children }: { children: React.ReactNode }) {
  return (
    <div data-bar className="sticky bottom-0 z-10 -mx-5 mt-auto -mb-5 flex flex-wrap items-center justify-between gap-3 rounded-b-[inherit] border-t border-line bg-surface px-5 py-3">
      {children}
    </div>
  );
}
