import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { wardRooms } from "@/server/admissions";
import { upcomingOrders } from "@/server/orders";
import { requireStaff } from "@/server/session";
import { shortDay, toServiceDate, vnToday } from "@/server/time";
import { StaffBar } from "@/app/_components/staff-bar";
import { ActionForm, NoticeArea, SubmitButton } from "@/app/_components/action-form";
import { DietBadge, RestrictionPill, dietShortName, dietStyle } from "@/app/_components/diet";
import { field } from "@/app/_components/ui";
import {
  admitAction,
  cancelUpcomingAction,
  changeDietAction,
  dischargeAction,
  editOrderAction,
  resetCodeAction,
  setRestrictionsAction,
  transferAction,
} from "./actions";

export const metadata: Metadata = { title: "Điều dưỡng · Đặt suất ăn" };

const MEAL_LABEL: Record<Meal, string> = { SANG: "Sáng", TRUA: "Trưa", TOI: "Tối" };
type SP = PageProps<"/dieu-duong">["searchParams"];

export default function NursePage({ searchParams }: PageProps<"/dieu-duong">) {
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-4 sm:px-6">
      <Suspense fallback={<div className="h-9" />}>
        <StaffBar area="nurse" />
      </Suspense>
      <NoticeArea>
        <Suspense fallback={<p className="mt-6 text-muted">Đang tải danh sách phòng…</p>}>
          <Ward searchParams={searchParams} />
        </Suspense>
      </NoticeArea>
    </main>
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

async function Ward({ searchParams }: { searchParams: SP }) {
  await requireStaff("nurse");
  const { khoa, phong } = await searchParams;
  const departments = await db.department.findMany({ orderBy: { floor: "asc" } });
  const current = departments.find((d) => String(d.id) === khoa) ?? departments[0];
  if (!current) return <p className="mt-6">Chưa có khoa nào.</p>;

  const [rooms, diets, tags] = await Promise.all([
    wardRooms(db, { departmentId: current.id }),
    db.dietCode.findMany({ orderBy: { code: "asc" } }),
    db.restrictionTag.findMany({ orderBy: { label: "asc" } }),
  ]);
  const tagLabel = new Map(tags.map((t) => [t.code, t.label]));
  const selected = rooms.find((r) => String(r.roomId) === phong) ?? rooms[0];
  const occupied = rooms.filter((r) => r.admission);
  const dietCounts = diets
    .map((d) => ({ ...d, n: occupied.filter((r) => r.admission!.dietCode === d.code).length }))
    .filter((d) => d.n > 0);
  const base = `/dieu-duong?khoa=${current.id}`;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-2xl font-semibold">
            {current.name.replace(" (mock)", "")} · Tầng {current.floor}
          </h1>
          <span className="text-[15px] text-muted">
            {occupied.length} BN · {rooms.length - occupied.length} trống
          </span>
        </div>
        <nav className="flex flex-wrap gap-2" aria-label="Khoa">
          {departments.map((d) => (
            <Link
              key={d.id}
              href={`/dieu-duong?khoa=${d.id}`}
              aria-current={d.id === current.id ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-lg border px-4 text-[15px] font-medium ${
                d.id === current.id ? "border-ink bg-ink text-white" : "border-line bg-surface"
              }`}
            >
              {d.name.replace(" (mock)", "")}
            </Link>
          ))}
        </nav>
      </div>
      <p className="mt-1 text-sm text-muted">Giai đoạn thử: chỉ nhãn mock &quot;Bệnh nhân A&quot;… không nhập tên, PID hay chẩn đoán thật.</p>

      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(300px,400px)_1fr]">
        <nav aria-label="Danh sách phòng" className="flex flex-col gap-1.5 md:max-h-[calc(100vh-180px)] md:overflow-y-auto md:pr-1">
          <div className="flex flex-wrap gap-1.5 pb-1">
            {dietCounts.map((d) => (
              <DietBadge key={d.code} code={d.code} name={`${dietShortName(d.name)} ${d.n}`} />
            ))}
          </div>
          {rooms.map((r) => {
            const on = r.roomId === selected?.roomId;
            const a = r.admission;
            const leftover = r.discharged.reduce((n, d) => n + d.upcomingOrders, 0);
            return (
              <Link
                key={r.roomId}
                href={`${base}&phong=${r.roomId}`}
                aria-current={on ? "true" : undefined}
                className={`relative grid min-h-16 grid-cols-[56px_1fr_auto] items-center gap-2 overflow-hidden rounded-xl py-2 pr-3 pl-4 ${
                  a ? "bg-surface" : "border-dashed bg-soft text-muted"
                } ${on ? "border-[3px] border-primary" : "border-[1.5px] border-line"}`}
              >
                {a && <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${dietStyle(a.dietCode).bar}`} />}
                <span className="text-lg font-semibold text-ink">{r.roomCode}</span>
                {a ? (
                  <span className="flex flex-col items-start gap-0.5">
                    <span className="text-[15px]">{a.label}</span>
                    <DietBadge code={a.dietCode} name={a.dietName} />
                  </span>
                ) : (
                  <span className="text-[15px]">Trống</span>
                )}
                <span className="flex flex-col items-end gap-1">
                  {a?.restrictions.slice(0, 1).map((c) => <RestrictionPill key={c} label={tagLabel.get(c) ?? c} />)}
                  {a && a.needsReview > 0 && (
                    <span className="rounded-full bg-warn-soft px-2 text-[13px] font-semibold text-warn">Xem lại</span>
                  )}
                  {leftover > 0 && (
                    <span className="rounded-full bg-warn-soft px-2 text-[13px] font-semibold text-warn">Còn {leftover} phiếu</span>
                  )}
                  {!a && <span className="text-[15px] font-semibold text-ink">+ Nhận BN</span>}
                </span>
              </Link>
            );
          })}
        </nav>

        <section className="rounded-xl border border-line bg-surface p-5">
          {selected ? (
            <RoomDetail
              room={selected}
              diets={diets}
              tags={tags}
              departmentId={current.id}
              suggestion={nextLabel(new Set(occupied.map((r) => r.admission!.label)))}
            />
          ) : (
            <p>Khoa chưa có phòng.</p>
          )}
        </section>
      </div>
    </>
  );
}

type Room = Awaited<ReturnType<typeof wardRooms>>[number];
type Diet = { code: string; name: string };
type Tag = { code: string; label: string };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-line pt-4">
      <h3 className="text-[15px] font-semibold text-muted">{title}</h3>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function TagChips({ tags, checked }: { tags: Tag[]; checked: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {tags.map((t) => (
        <label
          key={t.code}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-line px-4 text-[15px] has-checked:border-danger has-checked:bg-danger-soft has-checked:font-semibold has-checked:text-danger"
        >
          <input type="checkbox" name="restrictions" value={t.code} defaultChecked={checked.includes(t.code)} className="sr-only" />
          {t.label}
        </label>
      ))}
    </div>
  );
}

async function RoomDetail({
  room,
  diets,
  tags,
  departmentId,
  suggestion,
}: {
  room: Room;
  diets: Diet[];
  tags: Tag[];
  departmentId: number;
  suggestion: string;
}) {
  const a = room.admission;
  const tagLabel = new Map(tags.map((t) => [t.code, t.label]));
  const leftovers = room.discharged.filter((d) => d.upcomingOrders > 0);

  const discharged = await Promise.all(
    leftovers.map(async (d) => ({ ...d, orders: await upcomingOrders(db, { admissionId: d.id }) })),
  );

  return (
    <div className="flex flex-col gap-4">
      {discharged.map((d) => (
        <div key={d.id} className="rounded-xl border border-warn/30 bg-warn-soft p-4">
          <p className="text-[15px] font-semibold">
            {d.label} đã ra viện, còn {d.orders.length} phiếu vẫn nấu và tính tiền nếu không hủy.
          </p>
          <CancelOrders admissionId={d.id} label={d.label} roomCode={room.roomCode} orders={d.orders} />
        </div>
      ))}

      {a ? (
        <OccupiedDetail room={room} diets={diets} tags={tags} tagLabel={tagLabel} departmentId={departmentId} />
      ) : (
        <>
          <h2 className="text-2xl font-semibold">Phòng {room.roomCode} · Trống</h2>
          <ActionForm action={admitAction} notice="page" className="flex flex-col gap-4">
            <input type="hidden" name="roomId" value={room.roomId} />
            <label className="flex flex-col gap-1 text-[15px] font-medium">
              Nhãn bệnh nhân (mock)
              <input
                name="label"
                defaultValue={suggestion}
                required
                pattern="Bệnh nhân [A-Z]{1,3}"
                title='Dạng "Bệnh nhân A"'
                className={`${field} max-w-xs`}
              />
            </label>
            <label className="flex flex-col gap-1 text-[15px] font-medium">
              Chế độ ăn
              <select name="dietCode" defaultValue="BT" className={`${field} max-w-xs`}>
                {diets.map((d) => (
                  <option key={d.code} value={d.code}>
                    {dietShortName(d.name)}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-col gap-1 text-[15px] font-medium">
              Kiêng khem
              <TagChips tags={tags} checked={[]} />
            </div>
            <div>
              <SubmitButton className="min-h-14 px-6 text-base">Nhận bệnh nhân vào phòng {room.roomCode}</SubmitButton>
            </div>
          </ActionForm>
        </>
      )}
    </div>
  );
}

async function OccupiedDetail({
  room,
  diets,
  tags,
  tagLabel,
  departmentId,
}: {
  room: Room;
  diets: Diet[];
  tags: Tag[];
  tagLabel: Map<string, string>;
  departmentId: number;
}) {
  const a = room.admission!;
  const [orders, emptyRooms] = await Promise.all([
    upcomingOrders(db, { admissionId: a.id }),
    db.room.findMany({
      where: { admissions: { none: { dischargedAt: null } } },
      include: { department: true },
      orderBy: [{ departmentId: "asc" }, { code: "asc" }],
    }),
  ]);
  const slots = [...new Set(orders.map((o) => `${o.serviceDate}|${o.meal}`))];
  const menu = await db.menuItem.findMany({
    where: {
      OR: slots.map((k) => {
        const [d, m] = k.split("|");
        return { serviceDate: toServiceDate(d), meal: m as Meal };
      }),
    },
    include: { dish: true },
  });
  const menuFor = (date: string, meal: Meal) =>
    menu.filter((m) => m.meal === meal && m.serviceDate.toISOString().slice(0, 10) === date);
  const today = vnToday();

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">
            Phòng {room.roomCode} · {a.label}
          </h2>
          <p className="text-[15px] text-muted">Vào viện {a.admittedAt.toISOString().slice(8, 10)}/{a.admittedAt.toISOString().slice(5, 7)}</p>
        </div>
        <DietBadge code={a.dietCode} name={a.dietName} large />
      </div>
      {a.restrictions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {a.restrictions.map((c) => (
            <RestrictionPill key={c} label={tagLabel.get(c) ?? c} />
          ))}
        </div>
      )}

      <ActionForm action={resetCodeAction} className="flex flex-wrap items-center gap-3 text-[15px]">
        <input type="hidden" name="admissionId" value={a.id} />
        <span>
          Mã đặt món cho người nhà: <span className="font-mono text-lg font-semibold">{a.verifyCode}</span>
          {a.locked && <span className="ml-2 font-semibold text-danger">đang khóa do nhập sai</span>}
        </span>
        <SubmitButton variant="secondary">Cấp mã mới</SubmitButton>
      </ActionForm>

      <Section title="Phiếu từ hôm nay">
        {orders.length === 0 && <p className="text-[15px] text-muted">Chưa có phiếu nào. PVP sẽ lên hỏi nếu phòng chưa đặt.</p>}
        <ul className="flex flex-col">
          {orders.map((o) => (
            <li key={o.orderId} className="border-b border-line py-2 last:border-0">
              <ActionForm action={editOrderAction} className="grid grid-cols-[110px_1fr] items-center gap-x-3 gap-y-2 sm:grid-cols-[110px_1fr_auto]">
                <input type="hidden" name="orderId" value={o.orderId} />
                <input type="hidden" name="version" value={o.version} />
                <span className="text-[15px] text-muted">
                  {o.serviceDate === today ? "Hôm nay" : shortDay(o.serviceDate)} · {MEAL_LABEL[o.meal]}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <select name="dishId" defaultValue={o.patientDishId} aria-label="Món suất bệnh nhân" className={`${field} min-w-0 flex-1`}>
                    {!menuFor(o.serviceDate, o.meal).some((m) => m.dishId === o.patientDishId) && (
                      <option value={o.patientDishId}>{o.patientDish} (đã rút khỏi thực đơn)</option>
                    )}
                    {menuFor(o.serviceDate, o.meal).map((m) => (
                      <option key={m.dishId} value={m.dishId}>
                        {m.dish.name}
                      </option>
                    ))}
                  </select>
                  {o.guests > 0 && <span className="text-sm text-muted">+ {o.guests} khách</span>}
                  {o.needsReview && <span className="rounded-full bg-warn-soft px-2 text-[13px] font-semibold text-warn">Xem lại</span>}
                  {o.locked && (
                    <input name="reason" placeholder="Lý do sửa sau giờ chốt" required minLength={3} className={`${field} w-full`} />
                  )}
                </span>
                <SubmitButton variant="secondary">{o.locked ? "Sửa sau chốt" : "Lưu"}</SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Chế độ ăn và kiêng khem">
        <ActionForm action={changeDietAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="admissionId" value={a.id} />
          <select name="dietCode" defaultValue={a.dietCode} aria-label="Chế độ ăn" className={field}>
            {diets.map((d) => (
              <option key={d.code} value={d.code}>
                {dietShortName(d.name)}
              </option>
            ))}
          </select>
          <SubmitButton variant="secondary">Đổi chế độ ăn</SubmitButton>
        </ActionForm>
        <ActionForm action={setRestrictionsAction} className="mt-3 flex flex-col gap-2">
          <input type="hidden" name="admissionId" value={a.id} />
          <TagChips tags={tags} checked={a.restrictions} />
          <div>
            <SubmitButton variant="secondary">Lưu kiêng khem</SubmitButton>
          </div>
        </ActionForm>
      </Section>

      <Section title="Chuyển phòng">
        <ActionForm action={transferAction} notice="page" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="admissionId" value={a.id} />
          <select name="toRoomId" required defaultValue="" aria-label="Phòng mới" className={field}>
            <option value="" disabled>
              Chọn phòng trống…
            </option>
            {emptyRooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code}
                {r.departmentId !== departmentId ? ` · ${r.department.name.replace(" (mock)", "")}` : ""}
              </option>
            ))}
          </select>
          <SubmitButton variant="secondary">Chuyển phòng</SubmitButton>
        </ActionForm>
      </Section>

      <Section title="Hủy giúp người bệnh">
        <p className="text-sm text-muted">
          Chưa nối Orion Health nên hệ thống không tự hủy khi ra viện. Chỉ hủy khi người bệnh hoặc người nhà nhờ; không hủy
          thì phiếu vẫn nấu và tính tiền.
        </p>
        <CancelOrders admissionId={a.id} label={a.label} roomCode={room.roomCode} orders={orders} />
      </Section>

      <div className="flex justify-end border-t border-line pt-4">
        <ActionForm
          action={dischargeAction}
          notice="page"
          confirmText={`Cho ${a.label} (phòng ${room.roomCode}) ra viện?\n\nPhiếu đã đặt KHÔNG tự hủy. Nếu người bệnh muốn hủy bữa nào, dùng "Hủy giúp người bệnh" (làm được cả sau khi ra viện).`}
        >
          <input type="hidden" name="admissionId" value={a.id} />
          <SubmitButton variant="danger" className="min-h-14 px-6 text-base">
            Ra viện
          </SubmitButton>
        </ActionForm>
      </div>
    </>
  );
}

function CancelOrders({
  admissionId,
  label,
  roomCode,
  orders,
}: {
  admissionId: number;
  label: string;
  roomCode: string;
  orders: Awaited<ReturnType<typeof upcomingOrders>>;
}) {
  if (!orders.length) return <p className="mt-2 text-[15px] text-muted">Không còn phiếu nào từ hôm nay.</p>;
  const cancellable = orders.filter((o) => !o.locked).length;
  return (
    <ActionForm
      action={cancelUpcomingAction}
      notice="page"
      confirmText={`Hủy các bữa đã tick của ${label} (phòng ${roomCode})?`}
      className="mt-2 flex flex-col gap-1"
    >
      <input type="hidden" name="admissionId" value={admissionId} />
      {orders.map((o) => (
        <label
          key={o.orderId}
          className={`flex min-h-12 items-center gap-3 rounded-lg px-2 text-[15px] ${o.locked ? "text-muted" : "cursor-pointer hover:bg-soft"}`}
        >
          <input
            type="checkbox"
            name="orderIds"
            value={o.orderId}
            defaultChecked={!o.locked}
            disabled={o.locked}
            className="size-5 accent-danger"
          />
          <span className="w-28">
            {shortDay(o.serviceDate)} · {MEAL_LABEL[o.meal]}
          </span>
          <span className="flex-1">
            {o.patientDish}
            {o.guests > 0 && ` · khách × ${o.guests}`}
          </span>
          <span className="text-sm">{o.locked ? "Đã chốt · tính phí" : "Hủy được"}</span>
        </label>
      ))}
      {cancellable > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input name="reason" defaultValue="Người bệnh nhờ hủy khi ra viện" required minLength={3} aria-label="Lý do hủy" className={`${field} min-w-56 flex-1`} />
          <SubmitButton variant="danger">Hủy các bữa đã tick</SubmitButton>
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted">Các bữa còn lại đã qua giờ chốt, không hủy được.</p>
      )}
    </ActionForm>
  );
}
