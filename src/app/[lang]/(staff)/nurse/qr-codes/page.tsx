import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { requireStaff } from "@/server/session";
import { qrSvg, roomUrl } from "@/server/qr";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { PrintButton } from "../print-button";
import { QrPicker } from "../forms";
import { getExtracted } from "next-intl/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("In mã QR dán phòng") };
}

/**
 * Tờ QR dán phòng, khổ A5, mỗi phòng một tờ (theo AD02). ?room= một phòng, không có thì cả khoa.
 * Mã QR chỉ chứa đường dẫn tới phòng; người nhà vẫn phải nhập mã 4 số nên dán công khai được.
 */
export default function PrintQrPage({ searchParams }: PageProps<"/[lang]/nurse/qr-codes">) {
  return (
    <Suspense fallback={<div className="p-8"><CardSkeleton rows={3} /></div>}>
      <Sheets searchParams={searchParams} />
    </Suspense>
  );
}

async function Sheets({ searchParams }: Pick<PageProps<"/[lang]/nurse/qr-codes">, "searchParams">) {
  await connection();
  await requireStaff("nurse");
  const t = await getExtracted();
  const sp = await searchParams;
  const one = typeof sp.room === "string" ? Number(sp.room) : NaN;
  const khoa = typeof sp.departmentId === "string" ? Number(sp.departmentId) : NaN;
  const rooms = await db.room.findMany({
    where: Number.isInteger(one) ? { id: one } : Number.isInteger(khoa) ? { departmentId: khoa, active: true } : { active: true },
    include: { department: true },
    orderBy: { code: "asc" },
  });
  const sheets = await Promise.all(
    rooms.map(async (r) => ({ ...r, svg: await qrSvg(await roomUrl(r.qrToken)) })),
  );
  const back = Number.isInteger(khoa) ? `/nurse?departmentId=${khoa}${Number.isInteger(one) ? `&room=${one}&screen=code` : ""}` : "/nurse";

  return (
    <div className="flex flex-col gap-5 p-6 print:p-0">
      <style>{"@page { size: A5 portrait; margin: 0 }"}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link href={back} className="btn btn-ghost btn-sm">
          <Icon name="left" size={20} />
          {t("Quay lại")}
        </Link>
        <h1 className="flex-1 text-xl font-semibold">{t("In mã QR dán phòng · khổ A5, mỗi phòng một tờ")}</h1>
        {Number.isInteger(one) && Number.isInteger(khoa) && (
          <Link href={`/nurse/qr-codes?departmentId=${khoa}`} className="btn btn-ghost btn-sm">
            {t("Cả khoa")}
          </Link>
        )}
        <div className="w-48">
          <PrintButton label={t("In")} />
        </div>
      </div>
      <QrPicker rooms={sheets.map((r) => ({ id: r.id, code: r.code, department: r.department.name, floor: r.department.floor, svg: r.svg }))} />
    </div>
  );
}
