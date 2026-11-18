import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { listDepartments, listRooms } from "@/server/admin";
import { qrSvg, roomUrl } from "@/server/qr";
import { requireStaff } from "@/server/session";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import { FadeScroll } from "@/app/[lang]/_components/fade-scroll";
import { TIER_LABEL } from "@/app/[lang]/_components/dept";
import { CardSkeleton, EmptyState } from "@/app/[lang]/_components/states";
import { StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { QrSheet } from "@/app/[lang]/_components/qr-sheet";
import { Icon } from "@/app/[lang]/_components/icons";
import { AdminShell } from "../shell";
import { addDepartmentAction, setRoomActiveAction, updateDepartmentAction, updateRoomAction } from "../actions";
import { AddRoomForm } from "./add-room";
import { RoomPicker } from "./picker";
import { deptShort } from "@/app/[lang]/_components/dept";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Phòng và mã QR · Quản trị") };
}

/** AD02: khoa và phòng, chọn phòng để in tờ QR dán phòng, đổi mã QR khi tờ cũ bị lộ. */
export default function RoomsPage({ searchParams }: PageProps<"/[lang]/quan-tri/phong">) {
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

async function Rooms({ searchParams }: Pick<PageProps<"/[lang]/quan-tri/phong">, "searchParams">) {
  await connection();
  await requireStaff("admin");
  const t = await getExtracted();
  const locale = await getLocale();
  const sp = await searchParams;
  const departments = await listDepartments(db);
  const dept = departments.find((d) => String(d.id) === sp.khoa) ?? departments[0];
  const rooms = dept ? await listRooms(db, { departmentId: dept.id }) : [];
  const preview = rooms[0]
    ? { code: rooms[0].code, svg: await qrSvg(await roomUrl((await db.room.findUniqueOrThrow({ where: { id: rooms[0].id } })).qrToken)) }
    : null;
  const adding = sp.moi === "khoa";
  const editDept = sp["sua-khoa"] === "1" && dept;
  const editRoom = rooms.find((r) => String(r.id) === sp["sua-phong"]);
  const base = `/quan-tri/phong${dept ? `?khoa=${dept.id}` : ""}`;

  return (
    <AdminShell
      aside={
        dept && preview ? (
          <aside className="flex w-full flex-none flex-col bg-soft px-7 py-5 lg:w-[400px] xl:w-[460px]">
            {/* Ghim khung xem trước khi cuộn danh sách phòng dài. */}
            <div className="flex flex-col items-center gap-4 lg:sticky lg:top-5">
              <span className="meta self-start">{t("Xem trước · khổ A5, mỗi phòng một tờ")}</span>
              <QrSheet code={preview.code} department={dept.name} floor={dept.floor} svg={preview.svg} />
            </div>
          </aside>
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[26px] font-semibold">{t("Phòng và mã QR")}</h1>
        <div className="flex flex-wrap gap-2">
          {dept && (
            <Link href={`/quan-tri/phong?khoa=${dept.id}&sua-khoa=1`} className="btn btn-ghost btn-sm min-h-12 no-underline">
              <Icon name="edit" size={20} />
              {t("Sửa khoa")}
            </Link>
          )}
          <Link href={`/quan-tri/phong?${dept ? `khoa=${dept.id}&` : ""}moi=khoa`} className="btn btn-ghost btn-sm min-h-12 no-underline">
            <Icon name="plus" size={20} />
            {t("Thêm khoa")}
          </Link>
        </div>
      </div>
      {adding && (
        <ActionForm action={addDepartmentAction} className="card flex flex-wrap items-end gap-3 p-4">
          <label className="flex min-w-60 flex-1 flex-col gap-1.5">
            <span className="text-[15px] font-semibold">{t("Tên khoa")}</span>
            <input name="name" required minLength={2} maxLength={60} placeholder={t("vd. Khoa Nhi")} className="inp" />
            <FieldMessage name="name" />
          </label>
          <label className="flex w-28 flex-col gap-1.5">
            <span className="text-[15px] font-semibold">{t("Tầng")}</span>
            <input name="floor" type="number" required min={0} max={99} inputMode="numeric" className="inp num" />
          </label>
          <SubmitButton>{t("Thêm khoa")}</SubmitButton>
          <Link href={`/quan-tri/phong${dept ? `?khoa=${dept.id}` : ""}`} className="btn btn-ghost no-underline">
            {t("Hủy")}
          </Link>
        </ActionForm>
      )}
      {departments.length > 0 && (
        <FadeScroll label={t("Chọn khoa")} className="flex max-w-[640px] gap-1 rounded-[14px] bg-soft p-1">
          {departments.map((d) => (
            <Link
              key={d.id}
              href={`/quan-tri/phong?khoa=${d.id}`}
              aria-current={d.id === dept?.id ? "page" : undefined}
              className={`flex min-h-12 flex-1 items-center justify-center rounded-[11px] px-2 text-[15px] font-semibold whitespace-nowrap no-underline ${
                d.id === dept?.id ? "bg-surface text-ink shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"
              }`}
            >
              <span>
                {deptShort(d.name)} · <span className="num">{d._count.rooms}</span>
              </span>
            </Link>
          ))}
        </FadeScroll>
      )}
      {dept ? (
        <>
          {editDept && (
            <ActionForm action={updateDepartmentAction} className="card flex flex-wrap items-start gap-3 p-4">
              <input type="hidden" name="id" value={dept.id} />
              <label className="flex min-w-60 flex-1 flex-col gap-1.5">
                <span className="text-[15px] font-semibold">{t("Tên khoa")}</span>
                <input name="name" required minLength={2} maxLength={60} defaultValue={dept.name} className="inp" />
                <FieldMessage name="name" />
              </label>
              <label className="flex w-28 flex-col gap-1.5">
                <span className="text-[15px] font-semibold">{t("Tầng")}</span>
                <input name="floor" type="number" required min={0} max={99} inputMode="numeric" defaultValue={dept.floor} className="inp num" />
                <FieldMessage name="floor" />
              </label>
              <div className="flex gap-2 self-end">
                <SubmitButton>{t("Lưu khoa")}</SubmitButton>
                <Link href={base} className="btn btn-ghost no-underline">
                  {t("Hủy")}
                </Link>
              </div>
            </ActionForm>
          )}
          {editRoom && (
            <div className="card flex flex-col gap-3 p-4">
              <h2 className="text-lg font-bold">{t("Sửa phòng {code}", { code: editRoom.code })}</h2>
              <ActionForm action={updateRoomAction} className="flex flex-wrap items-start gap-3">
                <input type="hidden" name="id" value={editRoom.id} />
                <label className="flex w-56 flex-col gap-1.5">
                  <span className="text-[15px] font-semibold">{t("Số phòng")}</span>
                  <input
                    name="code"
                    required
                    minLength={2}
                    maxLength={12}
                    pattern="[A-Za-z0-9.\-]+"
                    title={t("Số phòng chỉ gồm chữ, số, dấu chấm hoặc gạch ngang")}
                    defaultValue={editRoom.code}
                    className="inp min-h-12 uppercase placeholder:normal-case"
                  />
                  <FieldMessage name="code" />
                  <span className="meta">{t("Đổi số phòng thì cần in lại tờ QR (tờ ghi số cũ)")}</span>
                </label>
                <label className="flex w-44 flex-col gap-1.5">
                  <span className="text-[15px] font-semibold">{t("Hạng phòng")}</span>
                  <select name="tier" defaultValue={editRoom.tier} className="inp min-h-12">
                    {(Object.keys(TIER_LABEL) as (keyof typeof TIER_LABEL)[]).map((k) => (
                      <option key={k} value={k}>
                        {tr(locale, TIER_LABEL[k])}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex gap-2 pt-[30px]">
                  <SubmitButton>{t("Lưu phòng")}</SubmitButton>
                  <Link href={base} className="btn btn-ghost no-underline">
                    {t("Hủy")}
                  </Link>
                </div>
              </ActionForm>
              <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
                {editRoom.active ? (
                  editRoom.occupied ? (
                    <span className="meta">{t("Phòng đang có bệnh nhân: chỉ ngừng dùng được khi phòng trống.")}</span>
                  ) : (
                    <ActionForm
                      action={setRoomActiveAction}
                      notice="page"
                      confirm={{
                        title: t("Ngừng dùng phòng {code}?", { code: editRoom.code }),
                        body: <p className="text-[15px]">{t("Phòng không còn trong danh sách nhận bệnh nhân và chuyển phòng. Phiếu cũ giữ nguyên.")}</p>,
                        confirmLabel: t("Ngừng dùng"),
                        note: t("Dùng lại được bất cứ lúc nào."),
                      }}
                    >
                      <input type="hidden" name="id" value={editRoom.id} />
                      <input type="hidden" name="active" value="0" />
                      <SubmitButton variant="secondary" className="!text-danger" pendingText={t("Đang lưu…")}>
                        {t("Ngừng dùng phòng")}
                      </SubmitButton>
                    </ActionForm>
                  )
                ) : (
                  <ActionForm action={setRoomActiveAction} notice="page">
                    <input type="hidden" name="id" value={editRoom.id} />
                    <input type="hidden" name="active" value="1" />
                    <SubmitButton>{t("Dùng lại phòng")}</SubmitButton>
                  </ActionForm>
                )}
              </div>
            </div>
          )}
          <AddRoomForm key={`add-${dept.id}`} departmentId={dept.id} codes={rooms.map((r) => r.code)} />
          <RoomPicker
            key={`picker-${dept.id}`}
            khoa={dept.id}
            rooms={rooms.map((r) => ({ id: r.id, code: r.code, tier: r.tier, active: r.active, occupied: r.occupied, printedAt: r.qrPrintedAt ? `${r.qrPrintedAt.toISOString()}` : null }))}
          />
        </>
      ) : (
        <EmptyState icon="grid" title={t("Chưa có khoa nào")}>
          {t("Bấm Thêm khoa để bắt đầu")}
        </EmptyState>
      )}
    </AdminShell>
  );
}
