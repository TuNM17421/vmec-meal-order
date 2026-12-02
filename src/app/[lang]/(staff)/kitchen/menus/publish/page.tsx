import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { requireStaff } from "@/server/session";
import { addDays, mondayOf, vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { NoticeArea } from "@/app/[lang]/_components/action-form";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { ImportPanel } from "../import-panel";
import { aiEnabled } from "@/server/ai";
import { getExtracted } from "next-intl/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Đăng thực đơn · Bếp") };
}

/** BEP02 / 02a / 02c: đăng thực đơn tuần từ file Excel, kèm ảnh món. */
export default function PublishPage({ searchParams }: PageProps<"/[lang]/kitchen/menus/publish">) {
  return (
    <>
      <Suspense fallback={<StaffBarSkeleton />}>
        <StaffBar area="kitchen" />
      </Suspense>
      <NoticeArea>
        <Suspense fallback={<div className="p-8"><CardSkeleton rows={2} /></div>}>
          <Panel searchParams={searchParams} />
        </Suspense>
      </NoticeArea>
    </>
  );
}

async function Panel({ searchParams }: { searchParams: PageProps<"/[lang]/kitchen/menus/publish">["searchParams"] }) {
  await connection();
  await requireStaff("kitchen");
  const { week: tuan } = await searchParams;
  // Mặc định tuần tới: bếp thường đăng thực đơn trước một tuần.
  const monday = typeof tuan === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tuan) ? mondayOf(tuan) : addDays(mondayOf(vnToday()), 7);
  const [diets, ai] = await Promise.all([db.dietCode.findMany({ orderBy: { code: "asc" } }), aiEnabled(db)]);
  return (
    <ImportPanel
      defaultWeek={{ from: monday, to: addDays(monday, 6) }}
      templateHref={`/api/v1/menus/template?week=${monday}`}
      diets={diets}
      ai={ai}
    />
  );
}
