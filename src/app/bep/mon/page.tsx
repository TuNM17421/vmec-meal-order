import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { requireStaff } from "@/server/session";
import { normalizeDishName } from "@/server/menu";
import { photoUrl } from "@/server/photos";
import { StaffBar, StaffBarSkeleton } from "@/app/_components/staff-bar";
import { NoticeArea } from "@/app/_components/action-form";
import { DietBadge } from "@/app/_components/diet";
import { DishPhoto } from "@/app/_components/dish-photo";
import { Icon } from "@/app/_components/icons";
import { CardSkeleton, EmptyState } from "@/app/_components/states";
import { DishForm } from "../dish-form";
import { CATEGORIES } from "../categories";
import { TRAIT_LABEL } from "@/server/traits";

export const metadata: Metadata = { title: "Danh mục món · Bếp" };

type SP = PageProps<"/bep/mon">["searchParams"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** BEP04: danh mục món theo nhóm, bảng có ảnh; thêm hoặc sửa món ở ngăn bên phải. */
export default function DishesPage({ searchParams }: PageProps<"/bep/mon">) {
  return (
    <>
      <Suspense fallback={<StaffBarSkeleton />}>
        <StaffBar area="kitchen" />
      </Suspense>
      <NoticeArea>
        <Suspense fallback={<div className="p-8"><CardSkeleton rows={3} /></div>}>
          <Dishes searchParams={searchParams} />
        </Suspense>
      </NoticeArea>
    </>
  );
}

const MEAL_SHORT: Record<string, string> = { SANG: "Sáng", TRUA: "Trưa", TOI: "Tối" };

async function Dishes({ searchParams }: { searchParams: SP }) {
  await connection();
  await requireStaff("kitchen");
  const sp = await searchParams;
  const [dishes, diets] = await Promise.all([
    // Mâm cơm là dòng hệ thống, không sửa ở danh mục.
    db.dish.findMany({ where: { mamTrack: null }, orderBy: { name: "asc" } }),
    db.dietCode.findMany({ orderBy: { code: "asc" } }),
  ]);
  const groups = CATEGORIES.map(([code, label]) => ({ code, label, n: dishes.filter((d) => d.category === code).length })).filter(
    (g) => g.n > 0 || g.code === one(sp.nhom),
  );
  const q = one(sp.q)?.trim() ?? "";
  const nhom = q ? undefined : (one(sp.nhom) ?? groups[0]?.code ?? "com");
  const thieuAnh = one(sp.anh) === "thieu";
  const chuaThe = one(sp.the) === "chua";
  const inGroup = (d: (typeof dishes)[number]) => (q ? normalizeDishName(d.name).includes(normalizeDishName(q)) : d.category === nhom);
  const list = dishes.filter((d) => inGroup(d) && (!thieuAnh || d.photoVersion == null) && (!chuaThe || !d.traitsSet));
  const missing = dishes.filter((d) => (q ? true : d.category === nhom) && d.photoVersion == null).length;
  const untagged = dishes.filter((d) => inGroup(d) && !d.traitsSet).length;
  const groupLabel = q ? `Tìm "${q}"` : (CATEGORIES.find(([c]) => c === nhom)?.[1] ?? nhom);
  const self = `/bep/mon?${new URLSearchParams({ ...(nhom ? { nhom } : {}), ...(q ? { q } : {}), ...(thieuAnh ? { anh: "thieu" } : {}), ...(chuaThe ? { the: "chua" } : {}) })}`;

  // Ngăn bên phải: ?sua=moi (thêm), ?sua=<id> (sửa), ?ten= điền sẵn tên (đi từ lỗi file).
  const sua = one(sp.sua) ?? (one(sp.ten) ? "moi" : undefined);
  const editing = sua && sua !== "moi" ? dishes.find((d) => String(d.id) === sua) : undefined;
  const back = one(sp.tu) === "dang" ? "/bep/thuc-don/dang" : self;
  const close = self;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
      <nav aria-label="Nhóm món" className="flex flex-none gap-1 overflow-x-auto border-b border-line bg-surface px-3.5 py-3 lg:w-[240px] lg:flex-col lg:border-r lg:border-b-0 lg:py-5">
        <span className="hidden px-3.5 pb-2.5 text-xl font-semibold lg:block">Danh mục món</span>
        {groups.map((g) => (
          <Link
            key={g.code}
            href={`/bep/mon?nhom=${g.code}`}
            aria-current={g.code === nhom ? "page" : undefined}
            className={`flex min-h-[52px] shrink-0 items-center justify-between gap-3 rounded-xl px-3.5 whitespace-nowrap text-base font-semibold no-underline ${
              g.code === nhom ? "bg-primary-soft text-primary-hover" : "text-ink hover:bg-soft"
            }`}
          >
            {g.label}
            <span className="meta num">{g.n}</span>
          </Link>
        ))}
      </nav>

      <main className="flex min-w-0 flex-1 flex-col gap-3.5 px-4 py-5 md:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] font-semibold">
              {groupLabel} <span className="meta num">· {list.length} món</span>
            </h1>
            {missing > 0 && (
              <Link
                href={thieuAnh ? self.replace(/&?anh=thieu/, "") : `${self}${self.endsWith("?") ? "" : "&"}anh=thieu`}
                className={`chip min-h-10 no-underline ${thieuAnh ? "on" : ""}`}
              >
                Thiếu ảnh {missing}
              </Link>
            )}
            {(untagged > 0 || chuaThe) && (
              <Link
                href={chuaThe ? self.replace(/&?the=chua/, "") : `${self}${self.endsWith("?") ? "" : "&"}the=chua`}
                className={`chip min-h-10 no-underline ${chuaThe ? "on" : ""}`}
              >
                Chưa gắn thẻ {untagged}
              </Link>
            )}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <form action="/bep/mon" className="relative min-w-0 flex-1 sm:flex-none">
              <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted">
                <Icon name="search" size={20} />
              </span>
              <input name="q" defaultValue={q} placeholder="Tìm món" aria-label="Tìm món" className="inp inp-sm w-full pl-11 sm:w-[260px]" />
            </form>
            <Link href={`${self}${self.endsWith("?") ? "" : "&"}sua=moi`} className="btn btn-pri min-h-12 no-underline">
              <Icon name="plus" size={20} />
              Thêm món
            </Link>
          </div>
        </div>

        {list.length ? (
          <div className="card overflow-x-auto">
            <table className="num w-full border-collapse">
              <thead>
                <tr className="border-b border-line text-left text-[13px] font-semibold text-muted">
                  <th className="w-[92px] px-3 py-2.5">Ảnh</th>
                  <th className="px-3 py-2.5">Tên món</th>
                  <th className="px-3 py-2.5">Luôn có</th>
                  <th className="px-3 py-2.5">Hợp chế độ</th>
                  <th className="px-3 py-2.5">Thành phần cần báo</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.id} className={`border-b border-line last:border-0 ${editing?.id === d.id ? "bg-primary-soft" : ""}`}>
                    <td className="px-3 py-2.5">
                      <DishPhoto src={photoUrl(d, 160)} alt={d.name} width={64} />
                    </td>
                    <td className="min-w-40 px-3 py-2.5 text-[15px] font-semibold">{d.name}</td>
                    <td className="px-3 py-2.5 text-[15px]">{d.standingMeals.length ? d.standingMeals.map((m) => MEAL_SHORT[m]).join(", ") : <span className="meta">Theo thực đơn ngày</span>}</td>
                    <td className="px-3 py-2.5">
                      <span className="flex flex-wrap gap-1">
                        {d.diets.length ? (
                          diets.filter((x) => d.diets.includes(x.code)).map((x) => <DietBadge key={x.code} code={x.code} name={x.name} />)
                        ) : (
                          <span className="meta">Chưa khai báo</span>
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-[15px]">
                      {!d.traitsSet ? (
                        <span className="pill pill-todo">Chưa gắn thẻ</span>
                      ) : d.traits.length ? (
                        d.traits.map((t) => TRAIT_LABEL[t] ?? t).join(", ")
                      ) : (
                        <span className="meta">Không có</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Link href={`${self}${self.endsWith("?") ? "" : "&"}sua=${d.id}`} className="btn btn-ghost btn-sm no-underline">
                        Sửa
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="card">
            <EmptyState icon="search" title={q ? "Không thấy món nào" : "Nhóm này chưa có món"}>
              {q ? "Thử tên ngắn hơn, hoặc thêm món mới" : "Bấm Thêm món để thêm"}
            </EmptyState>
          </div>
        )}
      </main>

      {sua && (sua === "moi" || editing) && (
        <aside className="flex w-full flex-none flex-col gap-3.5 overflow-y-auto border-t border-line lg:w-[400px] lg:border-t-0 lg:border-l bg-surface px-6 py-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">{editing ? "Sửa món" : "Thêm món mới"}</h2>
            <Link href={close} aria-label="Đóng" className="flex size-11 items-center justify-center rounded-xl text-muted hover:bg-soft">
              <Icon name="close" />
            </Link>
          </div>
          <DishForm
            key={sua}
            diets={diets}
            back={back}
            note={one(sp.tu) === "dang" ? "Món mới trong file thực đơn" : undefined}
            submitLabel={one(sp.tu) === "dang" ? "Lưu và quay lại file" : undefined}
            value={
              editing
                ? { id: editing.id, name: editing.name, category: editing.category, standingMeals: editing.standingMeals, diets: editing.diets, traits: editing.traitsSet ? editing.traits : null, photoSrc: photoUrl(editing, 640) }
                : { name: one(sp.ten)?.slice(0, 80) ?? "", category: nhom ?? "com", diets: diets.map((x) => x.code).filter((c) => c === "BT") }
            }
          />
        </aside>
      )}
    </div>
  );
}
