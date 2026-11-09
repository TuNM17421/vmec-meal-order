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
          <section
            key={r.id}
            className="flex h-[510px] w-[360px] flex-col items-center gap-3.5 rounded-md bg-surface p-7 text-center shadow-[0_6px_20px_rgba(28,42,56,.18)] print:h-[210mm] print:w-[148mm] print:break-after-page print:justify-center print:gap-6 print:rounded-none print:shadow-none"
          >
            <span className="flex items-center gap-2 font-bold text-primary print:text-2xl">
              <Icon name="logo" />
              Suất ăn tại phòng
            </span>
            <span className="num text-[56px] leading-[60px] font-bold print:text-[96px] print:leading-none">{r.code}</span>
            <span className="meta print:text-xl">
              {r.department.name.replace(" (mock)", "")} · Tầng {r.department.floor}
            </span>
            <span
              role="img"
              aria-label={`Mã QR phòng ${r.code}`}
              className="block size-[190px] print:size-[95mm] [&>svg]:size-full"
              dangerouslySetInnerHTML={{ __html: r.svg }}
            />
            <span className="text-base font-semibold print:text-2xl">Quét để đặt suất ăn</span>
            <span className="flex items-center gap-1.5 text-sm text-muted print:text-lg">
              <Icon name="wifiOff" size={18} />
              Dùng Wi-Fi bệnh viện · hỏi điều dưỡng mã 4 số
            </span>
          </section>
        ))}
      </div>
    </div>
  );
}
