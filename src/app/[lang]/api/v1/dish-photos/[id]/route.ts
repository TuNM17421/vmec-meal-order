import { PHOTO_WIDTHS, readDishPhoto, type PhotoWidth } from "@/server/photos";

/**
 * Ảnh món (WebP) từ thư mục storage/ trên máy. Không cần đăng nhập vì trang QR của người nhà cũng dùng;
 * ảnh chỉ là món ăn. URL có ?v= theo phiên bản ảnh nên cache lâu được.
 */
export async function GET(request: Request, { params }: RouteContext<"/[lang]/api/v1/dish-photos/[id]">) {
  const { id } = await params;
  const dishId = Number(id);
  if (!Number.isInteger(dishId) || dishId <= 0) return new Response("Không tìm thấy", { status: 404 });
  const w = Number(new URL(request.url).searchParams.get("width") ?? 160);
  const width = (PHOTO_WIDTHS as readonly number[]).includes(w) ? (w as PhotoWidth) : 160;
  const body = await readDishPhoto(dishId, width);
  if (!body) return new Response("Không tìm thấy", { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
