import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { getMealConfig, listCatalogs } from "@/server/admin";
import { requireStaff } from "@/server/session";
import { labelDay } from "@/server/time";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { DietBadge } from "@/app/_components/diet";
import { CardSkeleton } from "@/app/_components/states";
import { StaffBarSkeleton } from "@/app/_components/staff-bar";
import { AdminShell } from "../shell";
import { saveContactAction, saveDietAction, saveMealConfigAction, saveTagAction } from "../actions";
import { getSetting, SETTING_DEFAULTS } from "@/server/settings";

export const metadata: Metadata = { title: "Cấu hình · Quản trị" };

/** AD03: giờ chốt, số món thường lệ, danh mục chế độ ăn và kiêng khem. */
export default function ConfigPage() {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="p-6">
            <CardSkeleton rows={5} />
          </div>
        </>
      }
    >
      <Config />
    </Suspense>
  );
}

async function Config() {
  await connection();
  await requireStaff("admin");
  const [meals, { diets, tags }, contact] = await Promise.all([getMealConfig(db), listCatalogs(db), getSetting(db, "passwordContact")]);

  return (
    <AdminShell>
      <h1 className="text-[26px] font-semibold">Cấu hình</h1>
      <ActionForm action={saveMealConfigAction} className="card flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">Giờ chốt và số món mỗi bữa</h2>
          <span className="meta">Đổi giờ chốt áp dụng từ ngày phục vụ kế tiếp chưa bữa nào bị ảnh hưởng, số món áp dụng ngay</span>
        </div>
        <div className="grid grid-cols-[72px_minmax(0,260px)_minmax(0,140px)_minmax(0,130px)] items-center gap-3 border-b border-line pb-2 text-[13px] font-semibold text-muted">
          <span>Bữa</span>
          <span>Chốt vào</span>
          <span>Giờ chốt</span>
          <span>Số món thường lệ</span>
        </div>
        {meals.map((m) => (
          <div key={m.meal} className="grid grid-cols-[72px_minmax(0,260px)_minmax(0,140px)_minmax(0,130px)] items-center gap-3 border-b border-line pb-3 last:border-0">
            <span className="flex flex-col">
              <b className="text-[16px]">{m.label}</b>
              <span className="meta num">phát {m.serveTime}</span>
            </span>
            <span className="flex flex-col gap-1">
              <select name={`${m.meal}.dayOffset`} defaultValue={m.next?.dayOffset ?? m.dayOffset} aria-label={`Ngày chốt bữa ${m.label.toLowerCase()}`} className="inp min-h-12">
                <option value={-1}>Hôm trước</option>
                <option value={0}>Cùng ngày</option>
              </select>
              {m.next && (
                <span className="text-[13px] font-semibold text-d-dtd">
                  Đang dùng {m.time} {m.dayOffset === -1 ? "hôm trước" : "cùng ngày"} · mới từ {labelDay(m.next.from)}
                </span>
              )}
            </span>
            <input
              type="text"
              inputMode="numeric"
              pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
              placeholder="HH:MM"
              title="Giờ dạng 24 giờ, vd. 09:00"
              name={`${m.meal}.time`}
              required
              defaultValue={m.next?.time ?? m.time}
              aria-label={`Giờ chốt bữa ${m.label.toLowerCase()}`}
              className="inp num min-h-12"
            />
            <input
              type="number"
              name={`${m.meal}.usualMax`}
              required
              min={1}
              max={10}
              defaultValue={m.usualMax}
              inputMode="numeric"
              aria-label={`Số món thường lệ bữa ${m.label.toLowerCase()}`}
              className="inp num min-h-12"
            />
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="meta">Bữa có nhiều món hơn thường lệ chỉ bị cảnh báo, không bị chặn</span>
          <SubmitButton>Lưu giờ chốt và số món</SubmitButton>
        </div>
      </ActionForm>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card flex flex-col gap-2.5 p-5">
          <h2 className="text-lg font-bold">Chế độ ăn</h2>
          {diets.map((d) => (
            <ActionForm key={d.code} action={saveDietAction} className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-line pb-2.5">
              <input type="hidden" name="code" value={d.code} />
              <span className="flex flex-col gap-0.5">
                <DietBadge code={d.code} name={d.name} />
                <span className="meta num">
                  {d.code} · {d.inUse} BN
                </span>
              </span>
              <input name="name" required minLength={2} maxLength={40} defaultValue={d.name} aria-label={`Tên chế độ ${d.code}`} className="inp inp-sm" />
              <SubmitButton variant="secondary" className="btn-sm" pendingText="…">
                Lưu
              </SubmitButton>
            </ActionForm>
          ))}
          <ActionForm action={saveDietAction} className="flex flex-wrap items-center gap-2.5 pt-1">
            <input name="name" required minLength={2} maxLength={40} placeholder="Chế độ mới, vd. Ăn qua sonde" aria-label="Tên chế độ ăn mới" className="inp inp-sm min-w-0 flex-1" />
            <SubmitButton variant="secondary" className="btn-sm" pendingText="Đang thêm…">
              Thêm chế độ
            </SubmitButton>
          </ActionForm>
          <span className="meta">Mã tự sinh từ tên và không đổi về sau, vì món ăn và phiếu cũ đang dùng.</span>
        </section>

        <section className="card flex flex-col gap-2.5 p-5">
          <h2 className="text-lg font-bold">Kiêng khem, dị ứng</h2>
          {tags.map((t) => (
            <ActionForm key={t.code} action={saveTagAction} className="grid grid-cols-[minmax(0,1fr)_72px_auto] items-center gap-2.5 border-b border-line pb-2.5">
              <input type="hidden" name="code" value={t.code} />
              <input name="label" required minLength={2} maxLength={40} defaultValue={t.label} aria-label={`Tên ${t.code}`} className="inp inp-sm" />
              <span className="meta num text-right">{t.inUse} BN</span>
              <SubmitButton variant="secondary" className="btn-sm" pendingText="…">
                Lưu
              </SubmitButton>
            </ActionForm>
          ))}
          <ActionForm action={saveTagAction} className="flex flex-wrap items-center gap-2.5 pt-1">
            <input name="label" required minLength={2} maxLength={40} placeholder="Mục mới, vd. Dị ứng sữa" aria-label="Tên mục kiêng khem mới" className="inp inp-sm min-w-0 flex-1" />
            <SubmitButton variant="secondary" className="btn-sm" pendingText="Đang thêm…">
              Thêm
            </SubmitButton>
          </ActionForm>
          <span className="meta">Hiện thành chip cho điều dưỡng, PVP và người nhà chọn.</span>
        </section>
      </div>
      <ActionForm action={saveContactAction} className="card flex flex-col gap-3 p-5">
        <h2 className="text-lg font-bold">Khi nhân viên quên mật khẩu</h2>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold">Người hoặc nơi liên hệ</span>
          <input
            name="passwordContact"
            maxLength={200}
            defaultValue={contact}
            placeholder={SETTING_DEFAULTS.passwordContact}
            className="inp min-h-12"
          />
          <span className="meta">Hiện ở màn Đăng nhập: &quot;Liên hệ … để đặt lại mật khẩu&quot;. Ví dụ: phòng CNTT, máy lẻ 1234. Để trống thì ghi &quot;{SETTING_DEFAULTS.passwordContact}&quot;.</span>
        </label>
        <div className="flex justify-end">
          <SubmitButton>Lưu liên hệ</SubmitButton>
        </div>
      </ActionForm>
    </AdminShell>
  );
}
