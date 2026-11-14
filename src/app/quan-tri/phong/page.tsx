import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { listDepartments, listRooms } from "@/server/admin";
import { qrSvg, roomUrl } from "@/server/qr";
import { requireStaff } from "@/server/session";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { CardSkeleton, EmptyState } from "@/app/_components/states";
import { StaffBarSkeleton } from "@/app/_components/staff-bar";
import { QrSheet } from "@/app/_components/qr-sheet";
import { Icon } from "@/app/_components/icons";
import { AdminShell } from "../shell";
import { addDepartmentAction, addRoomAction } from "../actions";
import { RoomPicker } from "./picker";
import { deptShort } from "@/app/_components/dept";

export const metadata: Metadata = { title: "Khoa, phòng, mã QR · Quản trị" };

/** AD02: khoa và phòng, chọn phòng để in tờ QR dán phòng, đổi mã QR khi tờ cũ bị lộ. */
export default function RoomsPage({ searchParams }: PageProps<"/quan-tri/phong">) {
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
      <Rooms searchParams={searchParams} />
    </Suspense>
  );
}

async function Rooms({ searchParams }: Pick<PageProps<"/quan-tri/phong">, "searchParams">) {
  await connection();
  await requireStaff("admin");
  const sp = await searchParams;
  const departments = await listDepartments(db);
  const dept = departments.find((d) => String(d.id) === sp.khoa) ?? departments[0];
  const rooms = dept ? await listRooms(db, { departmentId: dept.id }) : [];
  const preview = rooms[0]
    ? { code: rooms[0].code, svg: await qrSvg(await roomUrl((await db.room.findUniqueOrThrow({ where: { id: rooms[0].id } })).qrToken)) }
    : null;
  const adding = sp.moi === "khoa";

  return (
    <AdminShell
      aside={
        dept && preview ? (
          <aside className="flex w-full flex-none flex-col items-center gap-4 bg-soft px-7 py-5 lg:w-[400px] xl:w-[460px]">
            <span className="meta self-start">Xem trước · khổ A5, mỗi phòng một tờ</span>
            <QrSheet code={preview.code} department={dept.name} floor={dept.floor} svg={preview.svg} />
          </aside>
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[26px] font-semibold">Khoa, phòng, mã QR</h1>
        <Link href={`/quan-tri/phong?${dept ? `khoa=${dept.id}&` : ""}moi=khoa`} className="btn btn-ghost btn-sm min-h-12 no-underline">
          <Icon name="plus" size={20} />
          Thêm khoa
        </Link>
      </div>
      {adding && (
        <ActionForm action={addDepartmentAction} className="card flex flex-wrap items-end gap-3 p-4">
          <label className="flex min-w-60 flex-1 flex-col gap-1.5">
            <span className="text-[15px] font-semibold">Tên khoa</span>
            <input name="name" required minLength={2} maxLength={60} placeholder="vd. Khoa Nhi" className="inp" />
          </label>
          <label className="flex w-28 flex-col gap-1.5">
            <span className="text-[15px] font-semibold">Tầng</span>
            <input name="floor" type="number" required min={0} max={99} inputMode="numeric" className="inp num" />
          </label>
          <SubmitButton>Thêm khoa</SubmitButton>
          <Link href={`/quan-tri/phong${dept ? `?khoa=${dept.id}` : ""}`} className="btn btn-ghost no-underline">
            Hủy
          </Link>
        </ActionForm>
      )}
      {departments.length > 0 && (
        <nav aria-label="Chọn khoa" className="flex max-w-[640px] gap-1 overflow-x-auto rounded-[14px] bg-soft p-1">
          {departments.map((d) => (
            <Link
              key={d.id}
              href={`/quan-tri/phong?khoa=${d.id}`}
              aria-current={d.id === dept?.id ? "page" : undefined}
              className={`flex min-h-12 flex-1 items-center justify-center rounded-[11px] px-2 text-[15px] font-semibold whitespace-nowrap no-underline ${
                d.id === dept?.id ? "bg-surface text-ink shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"
              }`}
            >
              {deptShort(d.name)} · <span className="num">{d._count.rooms}</span>
            </Link>
          ))}
        </nav>
      )}
      {dept ? (
        <>
          <ActionForm action={addRoomAction} className="flex flex-wrap items-center gap-2.5">
            <input type="hidden" name="departmentId" value={dept.id} />
            <input name="code" required minLength={2} maxLength={10} placeholder="Số phòng, vd. PH3B.16" aria-label="Số phòng mới" className="inp min-h-12 w-52" />
            <SubmitButton variant="secondary" pendingText="Đang thêm…">
              <Icon name="plus" size={20} />
              Thêm phòng
            </SubmitButton>
          </ActionForm>
          <RoomPicker
            key={dept.id}
            rooms={rooms.map((r) => ({ id: r.id, code: r.code, tier: r.tier, occupied: r.occupied, printedAt: r.qrPrintedAt ? `${r.qrPrintedAt.toISOString()}` : null }))}
          />
        </>
      ) : (
        <EmptyState icon="grid" title="Chưa có khoa nào">
          Bấm Thêm khoa để bắt đầu
        </EmptyState>
      )}
    </AdminShell>
  );
}
