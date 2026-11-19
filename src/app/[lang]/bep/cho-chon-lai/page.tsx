import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { requireStaff } from "@/server/session";
import { formatServiceDate, labelDay, toServiceDate, vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { CardSkeleton, EmptyState } from "@/app/[lang]/_components/states";
import { Icon } from "@/app/[lang]/_components/icons";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Phiếu cần chọn lại món · Bếp") };
}

/** Từ ô "Phiếu cần chọn lại món" ở Trang chủ bếp: phiếu nào, phòng nào, ai đang xử lý. */
export default function ReviewListPage() {
  return (
    <>
      <Suspense fallback={<StaffBarSkeleton />}>
        <StaffBar area="kitchen" live={["tat-ca"]} />
      </Suspense>
      <Suspense fallback={<div className="p-8"><CardSkeleton rows={3} /></div>}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  await connection();
  await requireStaff("kitchen");
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const orders = await db.mealOrder.findMany({
    where: { status: "OPEN", needsReview: true, serviceDate: { gte: toServiceDate(vnToday()) }, admission: { dischargedAt: null } },
    include: { room: { include: { department: true } }, admission: { select: { label: true } }, lines: { where: { kind: "PATIENT" }, include: { dish: true } } },
    orderBy: [{ serviceDate: "asc" }, { meal: "asc" }, { room: { code: "asc" } }],
  });
  return (
    <main className="flex flex-col gap-4 px-4 py-5 md:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/" className="btn btn-ghost btn-sm no-underline">
          <Icon name="left" size={20} />
          {t("Trang chủ")}
        </Link>
        <h1 className="text-[26px] font-semibold">{t("Phiếu cần chọn lại món")} · {orders.length}</h1>
      </div>
      <p className="note text-[15px]">
        {t("Món đã chọn bị bỏ khỏi thực đơn hoặc chế độ ăn vừa đổi. Phục vụ phòng đang hỏi lại người bệnh ở màn Lấy yêu cầu; điều dưỡng khoa cũng sửa được. Bếp không cần làm gì thêm.")}
      </p>
      {orders.length ? (
        <div className="card">
          {orders.map((o) => (
            <div key={o.id} className="grid grid-cols-[minmax(80px,auto)_minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-5 py-3.5 last:border-0">
              <b className="num text-lg">{o.room.code}</b>
              <span className="flex min-w-0 flex-col">
                <span className="text-[15px]">
                  {o.admission.label} · {o.lines[0]?.dish.name ?? t("Chưa có món")}
                </span>
                <span className="meta">{o.room.department.name}</span>
              </span>
              <span className="pill pill-warn num">
                {mt.name(o.meal)} {labelDay(formatServiceDate(o.serviceDate), locale)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState icon="check" title={t("Không còn phiếu nào cần chọn lại món")} />
      )}
    </main>
  );
}
