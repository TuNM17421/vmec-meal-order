import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { requireStaff } from "@/server/session";
import { normalizeDishName } from "@/server/menu";
import { photoUrl } from "@/server/photos";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { NoticeArea } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton, EmptyState } from "@/app/[lang]/_components/states";
import { DishForm } from "../dish-form";
import { DishTable } from "./dish-table";
import { CATEGORIES, categoryText } from "../categories";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Danh mục món · Bếp") };
}

type SP = PageProps<"/[lang]/kitchen/dishes">["searchParams"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** BEP04: danh mục món theo nhóm, bảng có ảnh; thêm hoặc sửa món ở ngăn bên phải. */
export default function DishesPage({ searchParams }: PageProps<"/[lang]/kitchen/dishes">) {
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

async function Dishes({ searchParams }: { searchParams: SP }) {
  await connection();
  await requireStaff("kitchen");
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const sp = await searchParams;
  const [dishes, diets] = await Promise.all([
    // Suất cơm là dòng hệ thống, không sửa ở danh mục.
    db.dish.findMany({ where: { mamTrack: null }, orderBy: { name: "asc" } }),
    db.dietCode.findMany({ where: { active: true }, orderBy: { code: "asc" } }),
  ]);
  const groups = CATEGORIES.map(([code]) => ({ code, label: categoryText(locale, code), n: dishes.filter((d) => d.category === code).length })).filter(
    (g) => g.n > 0 || g.code === one(sp.group),
  );
  const q = one(sp.q)?.trim() ?? "";
  const nhom = q ? undefined : (one(sp.group) ?? groups[0]?.code ?? "com");
  const thieuAnh = one(sp.photo) === "missing";
  const chuaThe = one(sp.tag) === "none";
  const inGroup = (d: (typeof dishes)[number]) => (q ? normalizeDishName(d.name).includes(normalizeDishName(q)) : d.category === nhom);
  const list = dishes.filter((d) => inGroup(d) && (!thieuAnh || d.photoVersion == null) && (!chuaThe || !d.traitsSet));
  const missing = dishes.filter((d) => (q ? true : d.category === nhom) && d.photoVersion == null).length;
  const untagged = dishes.filter((d) => inGroup(d) && !d.traitsSet).length;
  const found = CATEGORIES.find(([c]) => c === nhom)?.[1];
  const groupLabel = q ? t("Tìm \"{q}\"", { q }) : found ? categoryText(locale, nhom!) : nhom;
  const self = `/kitchen/dishes?${new URLSearchParams({ ...(nhom ? { group: nhom } : {}), ...(q ? { q } : {}), ...(thieuAnh ? { photo: "missing" } : {}), ...(chuaThe ? { tag: "none" } : {}) })}`;

  // Ngăn bên phải: ?edit=new (thêm), ?edit=<id> (sửa), ?name= điền sẵn tên (đi từ lỗi file).
  const sua = one(sp.edit) ?? (one(sp.name) ? "new" : undefined);
  const editing = sua && sua !== "new" ? dishes.find((d) => String(d.id) === sua) : undefined;
  const back = one(sp.from) === "publish" ? "/kitchen/menus/publish" : self;
  const close = self;

  return (
    // Từ lg: màn vừa khít chiều cao cửa sổ (trừ thanh trên 4rem), bảng món tự cuộn bên trong thay vì cuộn cả trang.
    // Máy tính bảng ngang (1024 đến 1279px): nhóm món là hàng tab trên cùng để bảng đủ rộng; từ 1280px mới thành cột trái 240px.
    <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:grid lg:max-h-[calc(100dvh-4rem)] lg:grid-cols-[minmax(0,1fr)_auto] lg:grid-rows-[auto_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_auto] xl:grid-rows-[minmax(0,1fr)]">
      <nav aria-label={t("Nhóm món")} className="no-scrollbar flex flex-none gap-1 overflow-x-auto border-b border-line bg-surface px-3.5 py-3 lg:col-span-2 xl:col-span-1 xl:flex-col xl:overflow-y-auto xl:border-r xl:border-b-0 xl:py-5">
        <span className="hidden px-3.5 pb-2.5 text-xl font-semibold xl:block">{t("Danh mục món")}</span>
        {groups.map((g) => (
          <Link
            key={g.code}
            href={`/kitchen/dishes?group=${g.code}`}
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

      <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5 px-4 py-5 md:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold">
              {groupLabel} <span className="meta num">· {t("{n, plural, other {# món}}", { n: list.length })}</span>
            </h1>
            {missing > 0 && (
              <Link
                href={thieuAnh ? self.replace(/&?photo=missing/, "") : `${self}${self.endsWith("?") ? "" : "&"}photo=missing`}
                className={`chip min-h-10 no-underline ${thieuAnh ? "on" : ""}`}
              >
                {t("Thiếu ảnh {n, number}", { n: missing })}
              </Link>
            )}
            {(untagged > 0 || chuaThe) && (
              <Link
                href={chuaThe ? self.replace(/&?tag=none/, "") : `${self}${self.endsWith("?") ? "" : "&"}tag=none`}
                className={`chip min-h-10 no-underline ${chuaThe ? "on" : ""}`}
              >
                {t("Chưa gắn thẻ {n, number}", { n: untagged })}
              </Link>
            )}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <form action="/kitchen/dishes" className="relative min-w-0 flex-1 sm:flex-none">
              <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted">
                <Icon name="search" size={20} />
              </span>
              <input name="q" defaultValue={q} placeholder={t("Tìm món")} aria-label={t("Tìm món")} className="inp inp-sm w-full pl-11 sm:w-[260px]" />
            </form>
            <Link href={`${self}${self.endsWith("?") ? "" : "&"}edit=new`} className="btn btn-pri min-h-12 no-underline">
              <Icon name="plus" size={20} />
              {t("Thêm món")}
            </Link>
          </div>
        </div>

        {list.length ? (
          <DishTable
            compact={!!(sua && (sua === "new" || editing))}
            editingId={editing?.id}
            rows={list.map((d) => ({
              id: d.id,
              name: d.name,
              photo: photoUrl(d, 160),
              standing: d.standingMeals.length ? d.standingMeals.map((m) => mt.name(m)).join(", ") : null,
              diets: diets.filter((x) => d.diets.includes(x.code)).map((x) => ({ code: x.code, name: x.name })),
              traits: d.traits,
              traitsSet: d.traitsSet,
              editHref: `${self}${self.endsWith("?") ? "" : "&"}edit=${d.id}`,
            }))}
          />
        ) : (
          <div className="card">
            <EmptyState icon="search" title={q ? t("Không thấy món nào") : t("Nhóm này chưa có món")}>
              {q ? t("Thử tên ngắn hơn, hoặc thêm món mới") : t("Bấm Thêm món để thêm")}
            </EmptyState>
          </div>
        )}
      </main>

      {sua && (sua === "new" || editing) && (
        <aside className="flex w-full flex-none flex-col gap-3.5 overflow-y-auto border-t border-line lg:w-[400px] lg:border-t-0 lg:border-l bg-surface px-6 py-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">{editing ? t("Sửa món") : t("Thêm món mới")}</h2>
            <Link href={close} aria-label={t("Đóng")} className="flex size-11 items-center justify-center rounded-xl text-muted hover:bg-soft">
              <Icon name="close" />
            </Link>
          </div>
          <DishForm
            key={sua}
            diets={diets}
            back={back}
            note={one(sp.from) === "publish" ? t("Món mới trong file thực đơn") : undefined}
            submitLabel={one(sp.from) === "publish" ? t("Lưu và quay lại file") : undefined}
            value={
              editing
                ? { id: editing.id, name: editing.name, category: editing.category, standingMeals: editing.standingMeals, diets: editing.diets, traits: editing.traitsSet ? editing.traits : null, photoSrc: photoUrl(editing, 640) }
                : { name: one(sp.name)?.slice(0, 80) ?? "", category: nhom ?? "com", diets: diets.map((x) => x.code).filter((c) => c === "BT") }
            }
          />
        </aside>
      )}
    </div>
  );
}
