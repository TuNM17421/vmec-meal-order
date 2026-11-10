import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { requireStaff } from "@/server/session";
import { qrSvg, roomUrl } from "@/server/qr";
import { Icon } from "@/app/_components/icons";
import { CardSkeleton } from "@/app/_components/states";
import { PrintButton } from "../print-button";
import { QrSheet } from "@/app/_components/qr-sheet";

export const metadata: Metadata = { title: "In mã QR dán phòng" };

/**
 * Tờ QR dán phòng, khổ A5, mỗi phòng một tờ (theo AD02). ?phong= một phòng, không có thì cả khoa.
 * Mã QR chỉ chứa đường dẫn tới phòng; người nhà vẫn phải nhập mã 4 số nên dán công khai được.
 */
export default function PrintQrPage({ searchParams }: PageProps<"/dieu-duong/in-qr">) {
  return (
    <Suspense fallback={<div className="p-8"><CardSkeleton rows={3} /></div>}>
      <Sheets searchParams={searchParams} />
    </Suspense>
  );
}

async function Sheets({ searchParams }: Pick<PageProps<"/dieu-duong/in-qr">, "searchParams">) {
  await connection();
  await requireStaff("nurse");
  const sp = await searchParams;
  const one = typeof sp.phong === "string" ? Number(sp.phong) : NaN;
  const khoa = typeof sp.khoa === "string" ? Number(sp.khoa) : NaN;
  const rooms = await db.room.findMany({
    where: Number.isInteger(one) ? { id: one } : Number.isInteger(khoa) ? { departmentId: khoa } : {},
    include: { department: true },
    orderBy: { code: "asc" },
  });
  const sheets = await Promise.all(
    rooms.map(async (r) => ({ ...r, svg: await qrSvg(await roomUrl(r.qrToken)) })),
  );
  const back = Number.isInteger(khoa) ? `/dieu-duong?khoa=${khoa}${Number.isInteger(one) ? `&phong=${one}&man=ma` : ""}` : "/dieu-duong";

  return (
    <div className="flex flex-col gap-5 p-6 print:p-0">
      <style>{"@page { size: A5 portrait; margin: 0 }"}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link href={back} className="btn btn-ghost btn-sm">
          <Icon name="left" size={20} />
          Quay lại
        </Link>
        <h1 className="flex-1 text-xl font-semibold">
          In mã QR · {sheets.length} phòng · khổ A5, mỗi phòng một tờ
        </h1>
        {Number.isInteger(one) && Number.isInteger(khoa) && (
          <Link href={`/dieu-duong/in-qr?khoa=${khoa}`} className="btn btn-ghost btn-sm">
            Cả khoa
          </Link>
        )}
        <div className="w-48">
          <PrintButton label="In" />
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
