import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { wardRooms } from "@/server/admissions";
import { requireStaff } from "@/server/session";
import { StaffBar, StaffBarSkeleton } from "@/app/_components/staff-bar";
import { NoticeArea } from "@/app/_components/action-form";
import { CardSkeleton } from "@/app/_components/states";
import { AnimatedList } from "@/app/_components/motion";
import { DietBadge, RestrictionPill, dietShortName, dietStyle } from "@/app/_components/diet";
import { vnTime } from "@/server/time";
import {
  AdmitScreen,
  CodeScreen,
  DetailScreen,
  DietScreen,
  DischargeScreen,
  EditOrderScreen,
  LateCancelScreen,
  TransferScreen,
  type Ctx,
} from "./screens";
import { deptShort, deptTitle } from "@/app/_components/dept";

export const metadata: Metadata = { title: "Điều dưỡng · Suất ăn nội trú" };

type SP = PageProps<"/dieu-duong">["searchParams"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * Màn điều dưỡng (DD01–DD08): danh sách phòng bên trái, bên phải là chi tiết hoặc màn thao tác.
 * ?khoa= khoa, ?phong= phòng đang chọn, ?man= màn thao tác (nhan, che-do, sua, ma, chuyen, huy).
 */
export default function NursePage({ searchParams }: PageProps<"/dieu-duong">) {
  return (
    <NoticeArea>
      <Suspense
        fallback={
          <>
            <StaffBarSkeleton />
            <div className="flex flex-1 gap-4 px-5 py-4">
              <div className="w-[400px]">
                <CardSkeleton rows={4} />
              </div>
              <div className="flex-1">
                <CardSkeleton rows={2} />
              </div>
            </div>
          </>
        }
      >
        <Ward searchParams={searchParams} />
      </Suspense>
    </NoticeArea>
  );
}

async function Ward({ searchParams }: { searchParams: SP }) {
  await connection();
  const staff = await requireStaff("nurse");
  const sp = await searchParams;
  const man = one(sp.man);
  const departments = await db.department.findMany({ orderBy: { id: "asc" } });
  const dept = departments.find((d) => String(d.id) === one(sp.khoa)) ?? departments[0];
  if (!dept) return <p className="p-6">Chưa có khoa nào.</p>;

  const [rooms, diets, tags] = await Promise.all([
    wardRooms(db, { departmentId: dept.id }),
    db.dietCode.findMany({ orderBy: { code: "asc" } }),
    db.restrictionTag.findMany({ orderBy: { label: "asc" } }),
  ]);
  const occupied = rooms.filter((r) => r.admission);
  const leftover = (r: (typeof rooms)[number]) => r.discharged.reduce((n, d) => n + d.upcomingOrders, 0);

  // Phòng mặc định theo màn: nhận BN → phòng trống đầu tiên; hủy → phòng đang có việc hủy.
  const fallback =
    (man === "nhan" && rooms.find((r) => !r.admission)) ||
    (man === "huy" && rooms.find((r) => leftover(r) > 0 || r.admission?.plannedDischargeAt)) ||
    ((man === "ma" || man === "che-do" || man === "chuyen" || man === "sua") && occupied[0]) ||
    rooms[0];
  const selected = rooms.find((r) => String(r.roomId) === one(sp.phong)) ?? fallback;

  const dietCounts = diets
    .map((d) => ({ ...d, n: occupied.filter((r) => r.admission!.dietCode === d.code).length }))
    .filter((d) => d.n > 0);
  const base = `/dieu-duong?khoa=${dept.id}`;
  const tagLabel = new Map(tags.map((t) => [t.code, t.label]));
  const unit = deptTitle(dept);

  const ctx: Ctx | null = selected
    ? { room: selected, base, roomBase: `${base}&phong=${selected.roomId}`, diets, tags, tagLabel, departments, deptId: dept.id, staffId: staff.id, sp: { phieu: one(sp.phieu), den: one(sp.den), lan: one(sp.lan) }, usedLabels: rooms.flatMap((r) => [...(r.admission ? [r.admission.label] : []), ...r.discharged.map((d) => d.label)]) }
    : null;

  let screen: React.ReactNode = <p>Khoa chưa có phòng.</p>;
  if (ctx && selected) {
    const a = selected.admission;
    const hasLeftover = selected.discharged.some((d) => d.upcomingOrders > 0);
    if (!a) {
      screen = hasLeftover && man !== "nhan" ? <LateCancelScreen ctx={ctx} /> : <AdmitScreen ctx={ctx} />;
    } else if (man === "huy" && hasLeftover && one(sp.lan)) {
      screen = <LateCancelScreen ctx={ctx} />;
    } else {
      screen =
        man === "che-do" ? <DietScreen ctx={ctx} />
        : man === "sua" ? <EditOrderScreen ctx={ctx} />
        : man === "ma" ? <CodeScreen ctx={ctx} />
        : man === "chuyen" ? <TransferScreen ctx={ctx} />
        : man === "huy" ? <DischargeScreen ctx={ctx} />
        : <DetailScreen ctx={ctx} />;
    }
  }

  return (
    <>
      <StaffBar area="nurse" title={unit} meta={`${occupied.length} BN · ${rooms.length - occupied.length} trống`} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-4 md:flex-row">
        <nav aria-label="Danh sách phòng" className="flex flex-none flex-col gap-1.5 md:max-h-[calc(100vh-96px)] md:w-[280px] lg:w-[340px] xl:w-[400px] md:overflow-y-auto md:pr-1">
          {departments.length > 1 && (
            <div className="flex flex-wrap gap-1.5 pb-1.5" aria-label="Khoa">
              {departments.map((d) => (
                <Link
                  key={d.id}
                  href={`/dieu-duong?khoa=${d.id}`}
                  aria-current={d.id === dept.id ? "page" : undefined}
                  className={`chip min-h-10 px-3.5 text-sm no-underline ${d.id === dept.id ? "on" : ""}`}
                >
                  {deptShort(d.name)}
                </Link>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 pb-1.5">
            {dietCounts.map((d) => (
              <DietBadge key={d.code} code={d.code} name={`${dietShortName(d.name)} ${d.n}`} />
            ))}
          </div>
          <AnimatedList as="div" className="flex flex-col gap-1.5">
          {rooms.map((r) => {
            const on = r.roomId === selected?.roomId;
            const a = r.admission;
            const left = leftover(r);
            const gone = r.discharged.find((d) => d.upcomingOrders > 0);
            const href = a ? `${base}&phong=${r.roomId}` : gone ? `${base}&phong=${r.roomId}&man=huy` : `${base}&phong=${r.roomId}&man=nhan`;
            const stripe = a ? dietStyle(a.dietCode).bar : gone ? dietStyle(gone.dietCode).bar : "";
            // Cột phải chỉ hiện 2 nhãn, còn lại gộp "+N" để tên và số phòng không bị ép.
            const pills = [
              a?.plannedDischargeAt && <span key="rv" className="pill pill-lock num">Ra viện {vnTime(a.plannedDischargeAt)}</span>,
              !a && gone && <span key="gone" className="pill pill-off num">Đã ra viện · còn {left} phiếu</span>,
              a && a.needsReview > 0 && <span key="xl" className="pill pill-warn">Xem lại</span>,
              a?.locked && <span key="km" className="pill pill-off">Khóa mã</span>,
              ...(a && !a.plannedDischargeAt ? a.restrictions.map((c) => <RestrictionPill key={c} label={tagLabel.get(c) ?? c} />) : []),
              a && left > 0 && <span key="cu" className="pill pill-off num">Còn {left} phiếu cũ</span>,
              !a && !gone && <span key="nhan" className="font-bold whitespace-nowrap text-ink">+ Nhận BN</span>,
            ].filter(Boolean);
            return (
              <Link
                key={r.roomId}
                href={href}
                aria-current={on ? "true" : undefined}
                className={`relative grid min-h-16 grid-cols-[minmax(64px,auto)_minmax(0,1fr)_auto] items-center gap-2.5 overflow-hidden rounded-xl border-[1.5px] py-2 pr-3 pl-[18px] text-[15px] text-ink no-underline ${
                  a || gone ? "bg-surface" : "border-dashed bg-soft text-muted"
                } ${on ? "border-primary shadow-[inset_0_0_0_1.5px_var(--color-primary)]" : "border-line"}`}
              >
                {stripe && <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${stripe}`} />}
                <span className="num text-lg font-semibold text-ink">{r.roomCode}</span>
                {a ? (
                  <span className="flex min-w-0 flex-col items-start gap-1 [&>*]:max-w-full [&>*]:overflow-hidden">
                    <span className="meta max-w-full truncate" title={a.label}>
                      {a.label}
                    </span>
                    <DietBadge code={a.dietCode} name={a.dietName} />
                  </span>
                ) : gone ? (
                  <span className="flex min-w-0 flex-col items-start gap-1 [&>*]:max-w-full [&>*]:overflow-hidden">
                    <span className="meta max-w-full truncate" title={gone.label}>
                      {gone.label}
                    </span>
                    <DietBadge code={gone.dietCode} name={gone.dietName} />
                  </span>
                ) : (
                  <span>Phòng trống</span>
                )}
                <span className="flex max-w-[112px] flex-col items-end gap-1 sm:max-w-[160px] [&>*]:max-w-full [&>*]:overflow-hidden">
                  {pills.slice(0, 2)}
                  {pills.length > 2 && (
                    <span className="pill pill-lock num" title={`Còn ${pills.length - 2} nhãn khác, mở phòng để xem`}>
                      +{pills.length - 2}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}
          </AnimatedList>
          <p className="meta px-1 pt-1">Giai đoạn thử: chỉ nhãn &quot;Bệnh nhân A&quot;…, không nhập tên, PID hay chẩn đoán thật.</p>
        </nav>

        <main className="card flex min-w-0 flex-1 flex-col gap-4 p-5 md:max-h-[calc(100vh-96px)] md:overflow-y-auto">{screen}</main>
      </div>
    </>
  );
}
