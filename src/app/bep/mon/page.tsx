import type { Metadata } from "next";
import { Suspense } from "react";
import { db } from "@/server/db";
import { requireStaff } from "@/server/session";
import { StaffBar } from "@/app/_components/staff-bar";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { createDishAction, updateDishAction } from "../actions";
import { field } from "@/app/_components/ui";

export const metadata: Metadata = { title: "Danh mục món · Đặt suất ăn" };

const CATEGORIES = [
  ["chao", "Cháo"],
  ["pho", "Phở"],
  ["bun", "Bún, miến"],
  ["banhmi", "Bánh mì"],
  ["ngucoc", "Ngũ cốc"],
  ["com", "Cơm"],
  ["sup", "Súp"],
  ["khac", "Khác"],
] as const;



export default function DishesPage({ searchParams }: PageProps<"/bep/mon">) {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6">
      <Suspense fallback={<div className="h-9" />}>
        <StaffBar area="kitchen" />
      </Suspense>
      <h1 className="mt-6 text-2xl font-semibold">Danh mục món</h1>
      <p className="mt-1 text-sm text-muted">
        Giá là giá một suất khách (VND). Suất bệnh nhân đã gồm trong viện phí. Tên món phải trùng với tên trong file Excel thực đơn.
      </p>
      <Suspense fallback={<p className="mt-6 text-muted">Đang tải…</p>}>
        <Dishes searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function CategorySelect({ value }: { value?: string }) {
  const known = CATEGORIES.some(([c]) => c === value);
  return (
    <select name="category" defaultValue={value ?? "com"} aria-label="Nhóm món" className={field}>
      {CATEGORIES.map(([c, label]) => (
        <option key={c} value={c}>
          {label}
        </option>
      ))}
      {value && !known && <option value={value}>{value}</option>}
    </select>
  );
}

async function Dishes({ searchParams }: { searchParams: PageProps<"/bep/mon">["searchParams"] }) {
  await requireStaff("kitchen");
  // Đi từ lỗi "chưa có món" khi nhập Excel: điền sẵn tên món.
  const { ten } = await searchParams;
  const prefill = typeof ten === "string" ? ten.slice(0, 80) : "";
  const dishes = await db.dish.findMany({
    orderBy: [{ category: "asc" }, { name: "asc" }],
    include: { _count: { select: { menuItems: true } } },
  });
  return (
    <>
      <section className="mt-6 rounded-xl border border-line bg-surface p-4">
        <h2 className="font-semibold">Thêm món</h2>
        <ActionForm action={createDishAction} className="mt-3 flex flex-wrap items-center gap-2">
          <input name="name" required defaultValue={prefill} autoFocus={!!prefill} placeholder="Tên món" aria-label="Tên món" className={`${field} min-w-48 flex-1`} />
          <CategorySelect />
          <input name="guestPrice" type="number" min={0} step={1000} required placeholder="Giá suất khách" aria-label="Giá suất khách" className={`${field} w-36`} />
          <SubmitButton>Thêm món</SubmitButton>
        </ActionForm>
      </section>

      <ul className="mt-6 flex flex-col divide-y divide-line rounded-xl border border-line bg-surface px-4">
        {dishes.map((d) => (
          <li key={d.id} className="py-2">
            <ActionForm action={updateDishAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={d.id} />
              <input name="name" defaultValue={d.name} required aria-label="Tên món" className={`${field} min-w-48 flex-1`} />
              <CategorySelect value={d.category} />
              <input name="guestPrice" type="number" min={0} step={1000} defaultValue={d.guestPrice} required aria-label="Giá suất khách" className={`${field} w-36`} />
              <span className="w-24 text-xs text-muted">{d._count.menuItems} lần lên thực đơn</span>
              <SubmitButton variant="secondary">Lưu</SubmitButton>
            </ActionForm>
          </li>
        ))}
      </ul>
    </>
  );
}
