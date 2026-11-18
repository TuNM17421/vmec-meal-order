import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { getMealConfig, listCatalogs } from "@/server/admin";
import { requireStaff } from "@/server/session";
import { addDays, labelDay, vnToday } from "@/server/time";
import { MealConfigForm } from "./meal-form";
import { CatalogRow } from "./catalog-row";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { DietBadge } from "@/app/[lang]/_components/diet";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { AdminShell } from "../shell";
import { saveContactAction, saveDietAction, saveTagAction } from "../actions";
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
      <MealConfigForm meals={meals} days={{ tomorrow: labelDay(addDays(vnToday(), 1)), after: labelDay(addDays(vnToday(), 2)) }} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card flex flex-col gap-2.5 p-5">
          <h2 className="text-lg font-bold">Chế độ ăn</h2>
          {diets.map((d) => (
            <CatalogRow key={d.code} kind="diet" code={d.code} value={d.name} inUse={d.inUse} active={d.active} badge={<DietBadge code={d.code} name={d.name} />} />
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
            <CatalogRow key={t.code} kind="tag" code={t.code} value={t.label} inUse={t.inUse} active={t.active} />
          ))}
          <ActionForm action={saveTagAction} className="flex flex-wrap items-center gap-2.5 pt-1">
            <input name="label" required minLength={2} maxLength={40} placeholder="Mục mới, vd. Dị ứng sữa" aria-label="Tên mục kiêng khem mới" className="inp inp-sm min-w-0 flex-1" />
            <SubmitButton variant="secondary" className="btn-sm" pendingText="Đang thêm…">
              Thêm
            </SubmitButton>
          </ActionForm>
          <span className="meta">Hiện thành chip cho điều dưỡng, PVP và người nhà chọn. Mục đã ngừng dùng không hiện trong lựa chọn mới.</span>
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
