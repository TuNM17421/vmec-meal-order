import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/server/db";
import { wardRooms } from "@/server/admissions";
import { requireStaff } from "@/server/session";
import { StaffBar } from "@/app/_components/staff-bar";
import { ActionForm, NoticeArea, SubmitButton } from "@/app/_components/action-form";
import { admitAction, cancelUpcomingAction, changeDietAction, dischargeAction, resetCodeAction } from "./actions";

export const metadata: Metadata = { title: "Điều dưỡng · Đặt suất ăn" };

const field = "rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900";

export default function NursePage({ searchParams }: PageProps<"/dieu-duong">) {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6">
      <Suspense fallback={<div className="h-9" />}>
        <StaffBar area="nurse" />
      </Suspense>
      <h1 className="mt-6 text-2xl font-semibold">Nhập viện, ra viện, chế độ ăn</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Giai đoạn thử chỉ dùng nhãn mock &quot;Bệnh nhân A&quot;, &quot;Bệnh nhân B&quot;… Không nhập tên, PID hay chẩn đoán thật.
      </p>
      <NoticeArea>
        <Suspense fallback={<p className="mt-6 text-zinc-500">Đang tải danh sách phòng…</p>}>
          <Ward searchParams={searchParams} />
        </Suspense>
      </NoticeArea>
    </main>
  );
}

/** Hủy phiếu chưa chốt khi người bệnh nhắc. Không nhắc thì phiếu vẫn nấu và tính tiền. */
function CancelForm({ admissionId, label, roomCode, count }: { admissionId: number; label: string; roomCode: string; count: number }) {
  return (
    <ActionForm
      action={cancelUpcomingAction}
      notice="page"
      confirmText={`Hủy các phiếu chưa chốt của ${label} (phòng ${roomCode})? Hiện còn ${count} phiếu từ hôm nay; phiếu đã qua giờ chốt vẫn giữ và tính tiền.`}
      className="flex flex-wrap items-center gap-2"
    >
      <input type="hidden" name="admissionId" value={admissionId} />
      <input
        name="reason"
        defaultValue="Người bệnh yêu cầu hủy"
        required
        minLength={3}
        aria-label="Lý do hủy"
        className={`${field} w-48`}
      />
      <SubmitButton variant="secondary">Hủy phiếu chưa chốt</SubmitButton>
    </ActionForm>
  );
}

/** Chữ cái đầu tiên chưa dùng cho nhãn mock, để gợi ý khi nhận bệnh nhân mới. */
function nextLabel(used: Set<string>): string {
  for (let i = 1; i < 26 * 27; i++) {
    let s = "";
    let n = i;
    while (n > 0) {
      s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
      n = Math.floor((n - 1) / 26);
    }
    if (!used.has(`Bệnh nhân ${s}`)) return `Bệnh nhân ${s}`;
  }
  return "Bệnh nhân";
}

async function Ward({ searchParams }: { searchParams: PageProps<"/dieu-duong">["searchParams"] }) {
  await requireStaff("nurse");
  const { khoa } = await searchParams;
  const departments = await db.department.findMany({ orderBy: { floor: "asc" } });
  const current = departments.find((d) => String(d.id) === khoa) ?? departments[0];
  if (!current) return <p className="mt-6">Chưa có khoa nào.</p>;

  const [rooms, diets, openLabels] = await Promise.all([
    wardRooms(db, { departmentId: current.id }),
    db.dietCode.findMany({ orderBy: { code: "asc" } }),
    db.admission.findMany({ where: { dischargedAt: null }, select: { label: true } }),
  ]);
  const suggestion = nextLabel(new Set(openLabels.map((a) => a.label)));
  const occupied = rooms.filter((r) => r.admission).length;

  return (
    <>
      <nav className="mt-4 flex flex-wrap gap-2 text-sm" aria-label="Khoa">
        {departments.map((d) => (
          <Link
            key={d.id}
            href={`/dieu-duong?khoa=${d.id}`}
            aria-current={d.id === current.id ? "page" : undefined}
            className={`rounded-lg border px-3 py-1.5 ${
              d.id === current.id
                ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                : "border-zinc-300 dark:border-zinc-700"
            }`}
          >
            {d.name} · tầng {d.floor}
          </Link>
        ))}
      </nav>
      <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
        {occupied}/{rooms.length} phòng có bệnh nhân
      </p>

      <ul className="mt-4 flex flex-col gap-3">
        {rooms.map((r) => (
          <li key={r.roomId} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-lg font-semibold">Phòng {r.roomCode}</span>
              {r.admission ? (
                <span>
                  {r.admission.label} · {r.admission.dietName}
                </span>
              ) : (
                <span className="text-zinc-500">Trống</span>
              )}
            </div>

            {r.discharged.map((d) => (
              <div key={d.id} className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-2 text-sm dark:bg-amber-950">
                <span>
                  {d.label} đã ra viện, còn {d.upcomingOrders} phiếu từ hôm nay vẫn tính tiền.
                </span>
                <CancelForm admissionId={d.id} label={d.label} roomCode={r.roomCode} count={d.upcomingOrders} />
              </div>
            ))}

            {r.admission ? (
              <div className="mt-2 flex flex-wrap items-start gap-x-6 gap-y-2">
                <ActionForm action={changeDietAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="admissionId" value={r.admission.id} />
                  <select name="dietCode" defaultValue={r.admission.dietCode} aria-label="Chế độ ăn" className={field}>
                    {diets.map((d) => (
                      <option key={d.code} value={d.code}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <SubmitButton variant="secondary">Đổi chế độ ăn</SubmitButton>
                </ActionForm>

                <ActionForm action={resetCodeAction} className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="hidden" name="admissionId" value={r.admission.id} />
                  <span>
                    Mã đặt món: <span className="font-mono font-semibold">{r.admission.verifyCode}</span>
                    {r.admission.locked && <span className="ml-1 text-red-700">(đang khóa do nhập sai)</span>}
                  </span>
                  <SubmitButton variant="secondary">Cấp mã mới</SubmitButton>
                </ActionForm>

                {r.admission.upcomingOrders > 0 && (
                  <CancelForm admissionId={r.admission.id} label={r.admission.label} roomCode={r.roomCode} count={r.admission.upcomingOrders} />
                )}

                <ActionForm
                  action={dischargeAction}
                  notice="page"
                  confirmText={`Cho ${r.admission.label} (phòng ${r.roomCode}) ra viện?\n\nPhiếu đã đặt KHÔNG tự hủy: vẫn được nấu và tính tiền. Nếu người bệnh muốn hủy, bấm "Hủy phiếu chưa chốt" (trước hoặc sau khi ra viện đều được, miễn bữa chưa chốt).`}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input type="hidden" name="admissionId" value={r.admission.id} />
                  <SubmitButton variant="danger">Ra viện</SubmitButton>
                </ActionForm>
              </div>
            ) : (
              <ActionForm action={admitAction} notice="page" className="mt-2 flex flex-wrap items-center gap-2">
                <input type="hidden" name="roomId" value={r.roomId} />
                <input
                  name="label"
                  defaultValue={suggestion}
                  required
                  pattern="Bệnh nhân [A-Z]{1,3}"
                  title='Dạng "Bệnh nhân A"'
                  aria-label="Nhãn bệnh nhân (mock)"
                  className={`${field} w-40`}
                />
                <select name="dietCode" defaultValue="BT" aria-label="Chế độ ăn" className={field}>
                  {diets.map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <SubmitButton>Nhận bệnh nhân</SubmitButton>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
