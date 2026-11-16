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
import { Icon } from "@/app/_components/icons";
import { CardSkeleton, EmptyState } from "@/app/_components/states";
import { DishForm } from "../dish-form";
import { DishTable } from "./dish-table";
import { CATEGORIES } from "../categories";
import { aiEnabled } from "@/server/ai";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { reviewDishSuggestionsAction, suggestDishTraitsAction } from "../actions";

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
  const [dishes, diets, ai] = await Promise.all([
    // Mâm cơm là dòng hệ thống, không sửa ở danh mục.
    db.dish.findMany({ where: { mamTrack: null }, orderBy: { name: "asc" } }),
    db.dietCode.findMany({ where: { active: true }, orderBy: { code: "asc" } }),
    aiEnabled(db),
  ]);
  // Gợi ý AI chờ duyệt: món chưa gắn thẻ có gợi ý. ?the=ai xem tất cả, không theo nhóm.
  const pendingAi = dishes.filter((d) => !d.traitsSet && d.traitsSuggestedAt);
  const askable = dishes.filter((d) => !d.traitsSet && !d.traitsSuggestedAt).length;
  const aiView = one(sp.the) === "ai";
  const groups = CATEGORIES.map(([code, label]) => ({ code, label, n: dishes.filter((d) => d.category === code).length })).filter(
    (g) => g.n > 0 || g.code === one(sp.nhom),
  );
  const q = one(sp.q)?.trim() ?? "";
  const nhom = q || aiView ? undefined : (one(sp.nhom) ?? groups[0]?.code ?? "com");
  const thieuAnh = one(sp.anh) === "thieu";
  const chuaThe = one(sp.the) === "chua";
  const inGroup = (d: (typeof dishes)[number]) => (q ? normalizeDishName(d.name).includes(normalizeDishName(q)) : d.category === nhom);
  const list = aiView ? pendingAi : dishes.filter((d) => inGroup(d) && (!thieuAnh || d.photoVersion == null) && (!chuaThe || !d.traitsSet));
  const missing = dishes.filter((d) => (q ? true : d.category === nhom) && d.photoVersion == null).length;
  const untagged = dishes.filter((d) => inGroup(d) && !d.traitsSet).length;
  const groupLabel = aiView ? "Gợi ý AI chờ duyệt" : q ? `Tìm "${q}"` : (CATEGORIES.find(([c]) => c === nhom)?.[1] ?? nhom);
  const self = `/bep/mon?${new URLSearchParams({ ...(nhom ? { nhom } : {}), ...(q ? { q } : {}), ...(thieuAnh ? { anh: "thieu" } : {}), ...(chuaThe ? { the: "chua" } : aiView ? { the: "ai" } : {}) })}`;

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
            {(pendingAi.length > 0 || aiView) && (
              <Link href={aiView ? "/bep/mon" : "/bep/mon?the=ai"} className={`chip min-h-10 no-underline ${aiView ? "on" : ""}`}>
                Gợi ý AI chờ duyệt {pendingAi.length}
              </Link>
            )}
          </div>
          <div className="flex flex-wrap gap-2.5">
            {ai && askable > 0 && !aiView && (
              <ActionForm action={suggestDishTraitsAction} notice="page" className="contents">
                <SubmitButton variant="secondary" pendingText="AI đang gợi ý…" className="min-h-12">
                  AI gợi ý thẻ cho {askable} món chưa gắn
                </SubmitButton>
              </ActionForm>
            )}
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

        {aiView && pendingAi.length > 0 && (
          <ActionForm action={reviewDishSuggestionsAction} notice="page" className="card flex flex-wrap items-center gap-3 border-primary px-4 py-3">
            {pendingAi.map((d) => (
              <input key={d.id} type="hidden" name="id" value={d.id} />
            ))}
            <span className="flex-1 text-[15px]">
              AI chỉ đoán theo tên món. Xem từng dòng, sửa món nào chưa đúng, rồi nhận. Món chưa nhận vẫn được cảnh báo mức &quot;có thể&quot;.
            </span>
            <SubmitButton pendingText="Đang nhận…">Nhận tất cả {pendingAi.length} gợi ý</SubmitButton>
          </ActionForm>
        )}

        {list.length ? (
          <DishTable
            dietName={Object.fromEntries(diets.map((x) => [x.code, x.name]))}
            compact={!!(sua && (sua === "moi" || editing))}
            editingId={editing?.id}
            rows={list.map((d) => ({
              id: d.id,
              name: d.name,
              photo: photoUrl(d, 160),
              standing: d.standingMeals.length ? d.standingMeals.map((m) => MEAL_SHORT[m]).join(", ") : null,
              diets: diets.filter((x) => d.diets.includes(x.code)).map((x) => ({ code: x.code, name: x.name })),
              traits: d.traits,
              traitsSet: d.traitsSet,
              ai: !d.traitsSet && d.traitsSuggestedAt ? { category: d.categorySuggested, traits: d.traitsSuggested, diets: d.dietsSuggested, unsure: d.suggestUnsure } : undefined,
              editHref: `${self}${self.endsWith("?") ? "" : "&"}sua=${d.id}`,
            }))}
          />
        ) : (
          <div className="card">
            <EmptyState icon="search" title={aiView ? "Không còn gợi ý chờ duyệt" : q ? "Không thấy món nào" : "Nhóm này chưa có món"}>
              {aiView ? "Mọi gợi ý đã được nhận hoặc bỏ" : q ? "Thử tên ngắn hơn, hoặc thêm món mới" : "Bấm Thêm món để thêm"}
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
