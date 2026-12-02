import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { qrSvg, roomUrl } from "@/server/qr";
import { requireStaff } from "@/server/session";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { QrSheet } from "@/app/[lang]/_components/qr-sheet";
import { PrintAndMark } from "./print-and-mark";
import { getExtracted } from "next-intl/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("In mã QR · Quản trị") };
}

/** In tờ QR cho các phòng quản trị đã chọn ở AD02. ?ids=1,2,3 */
export default function AdminPrintQr({ searchParams }: PageProps<"/[lang]/admin/rooms/print">) {
  return (
    <Suspense fallback={<div className="p-8"><CardSkeleton rows={3} /></div>}>
      <Sheets searchParams={searchParams} />
    </Suspense>
  );
}

async function Sheets({ searchParams }: Pick<PageProps<"/[lang]/admin/rooms/print">, "searchParams">) {
  await connection();
  await requireStaff("admin");
  const t = await getExtracted();
  const sp = await searchParams;
  const ids = (typeof sp.ids === "string" ? sp.ids : "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
  const rooms = await db.room.findMany({ where: { id: { in: ids } }, include: { department: true }, orderBy: { code: "asc" } });
  const sheets = await Promise.all(rooms.map(async (r) => ({ ...r, svg: await qrSvg(await roomUrl(r.qrToken)) })));
  const back = rooms[0] ? `/admin/rooms?departmentId=${rooms[0].departmentId}` : "/admin/rooms";
  return (
    <div className="flex flex-col gap-5 p-6 print:p-0">
      <style>{"@page { size: A5 portrait; margin: 0 }"}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link href={back} className="btn btn-ghost btn-sm no-underline">
          <Icon name="left" size={20} />
          {t("Quay lại")}
        </Link>
        <h1 className="flex-1 text-xl font-semibold">{t("In mã QR · {n, plural, other {# phòng}} · khổ A5, mỗi phòng một tờ", { n: sheets.length })}</h1>
        <div className="w-48">
          <PrintAndMark roomIds={rooms.map((r) => r.id)} back={back} />
        </div>
      </div>
      <div className="flex flex-wrap gap-6 print:block print:gap-0">
        {sheets.map((r) => (
          <QrSheet key={r.id} code={r.code} department={r.department.name} floor={r.department.floor} svg={r.svg} />
        ))}
      </div>
    </div>
  );
}
