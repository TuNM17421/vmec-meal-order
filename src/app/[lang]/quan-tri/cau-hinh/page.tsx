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
import { saveContactAction, saveDietAction, saveTagAction, setAiAction } from "../actions";
import { aiConfigured, aiUsageThisMonth } from "@/server/ai";
import { getSetting, SETTING_DEFAULTS } from "@/server/settings";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Cấu hình · Quản trị") };
}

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
  const t = await getExtracted();
  const locale = await getLocale();
  const defContact = tr(locale, SETTING_DEFAULTS.passwordContact);
  const [meals, { diets, tags }, contact, aiSwitch, usage] = await Promise.all([
    getMealConfig(db),
    listCatalogs(db),
    getSetting(db, "passwordContact"),
    getSetting(db, "aiSuggest"),
    aiUsageThisMonth(db),
  ]);
  const aiOn = aiSwitch === "1";
  const hasKey = aiConfigured();

  return (
    <AdminShell>
      <h1 className="text-[26px] font-semibold">{t("Cấu hình")}</h1>
      <MealConfigForm meals={meals} days={{ tomorrow: labelDay(addDays(vnToday(), 1), locale), after: labelDay(addDays(vnToday(), 2), locale) }} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card flex flex-col gap-2.5 p-5">
          <h2 className="text-lg font-bold">{t("Chế độ ăn")}</h2>
          {diets.map((d) => (
            <CatalogRow key={d.code} kind="diet" code={d.code} value={d.name} inUse={d.inUse} active={d.active} badge={<DietBadge code={d.code} name={d.name} />} />
          ))}
          <ActionForm action={saveDietAction} className="flex flex-wrap items-center gap-2.5 pt-1">
            <input name="name" required minLength={2} maxLength={40} placeholder={t("Chế độ mới, vd. Ăn qua sonde")} aria-label={t("Tên chế độ ăn mới")} className="inp inp-sm min-w-0 flex-1" />
            <SubmitButton variant="secondary" className="btn-sm" pendingText={t("Đang thêm…")}>
              {t("Thêm chế độ")}
            </SubmitButton>
          </ActionForm>
          <span className="meta">{t("Mã tự sinh từ tên và không đổi về sau, vì món ăn và phiếu cũ đang dùng.")}</span>
        </section>

        <section className="card flex flex-col gap-2.5 p-5">
          <h2 className="text-lg font-bold">{t("Kiêng khem, dị ứng")}</h2>
          {tags.map((g) => (
            <CatalogRow key={g.code} kind="tag" code={g.code} value={g.label} inUse={g.inUse} active={g.active} family={g.patientSelectable} />
          ))}
          <ActionForm action={saveTagAction} className="flex flex-wrap items-center gap-2.5 pt-1">
            <input name="label" required minLength={2} maxLength={40} placeholder={t("Mục mới, vd. Dị ứng sữa")} aria-label={t("Tên mục kiêng khem mới")} className="inp inp-sm min-w-0 flex-1" />
            <SubmitButton variant="secondary" className="btn-sm" pendingText={t("Đang thêm…")}>
              {t("Thêm")}
            </SubmitButton>
          </ActionForm>
          <span className="meta">{t("Hiện thành chip cho điều dưỡng và PVP chọn. Người nhà chỉ thấy mục đánh dấu \"Người nhà chọn được\" (dị ứng, theo chỉ định, tôn giáo). Mục đã ngừng dùng không hiện trong lựa chọn mới.")}</span>
        </section>
      </div>
      <ActionForm action={saveContactAction} className="card flex flex-col gap-3 p-5">
        <h2 className="text-lg font-bold">{t("Khi nhân viên quên mật khẩu")}</h2>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold">{t("Người hoặc nơi liên hệ")}</span>
          <input
            name="passwordContact"
            maxLength={200}
            defaultValue={contact}
            placeholder={defContact}
            className="inp min-h-12"
          />
          <span className="meta">
            {t("Hiện ở màn Đăng nhập: “Liên hệ … để đặt lại mật khẩu”. Ví dụ: phòng CNTT, máy lẻ 1234. Để trống thì ghi “{contact}”.", { contact: defContact })}
          </span>
        </label>
        <div className="flex justify-end">
          <SubmitButton>{t("Lưu liên hệ")}</SubmitButton>
        </div>
      </ActionForm>
      <ActionForm action={setAiAction} className="card flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Dùng AI gợi ý</h2>
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${aiOn && hasKey ? "bg-primary-soft text-primary" : "bg-soft text-muted"}`}>
            {aiOn ? (hasKey ? "Đang bật" : "Bật, nhưng chưa có khóa API") : "Đang tắt"}
          </span>
        </div>
        <p className="text-[15px]">
          AI gợi ý thẻ thành phần cho món, cảnh báo kiêng khem mức &quot;có thể&quot; và tóm tắt phản hồi tuần. AI chỉ gợi ý, người dùng duyệt rồi mới lưu.
          Chỉ gửi sang OpenAI tên món, mã chế độ ăn, mã kiêng khem, số liệu gộp, và ghi chú ăn uống khi điều dưỡng bấm &quot;Gợi ý nhãn&quot;; không gửi tên, PID hay phòng của người bệnh.
        </p>
        {!hasKey && <p className="meta">Máy chủ chưa có OPENAI_API_KEY trong .env, nên mọi phần AI đang ẩn.</p>}
        <p className="meta">
          Tháng này: {usage.calls} lần gọi{usage.failed ? `, ${usage.failed} lần lỗi` : ""}, chi phí ước tính khoảng ${usage.costUsd.toFixed(2)}.
        </p>
        <input type="hidden" name="on" value={aiOn ? "0" : "1"} />
        <div className="flex justify-end">
          <SubmitButton variant={aiOn ? "secondary" : undefined}>{aiOn ? "Tắt AI gợi ý" : "Bật AI gợi ý"}</SubmitButton>
        </div>
      </ActionForm>
    </AdminShell>
  );
}
