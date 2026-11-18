import { Icon } from "./icons";
import { useExtracted } from "next-intl";

/**
 * Ảnh món khung 4:3. Chưa có ảnh: phía nhân viên hiện viền đứt và biểu tượng máy ảnh (nhắc bếp đăng ảnh),
 * phía người bệnh (plain) chỉ là khung xám tĩnh.
 */
export function DishPhoto({ src, alt, width, className, plain }: { src: string | null; alt: string; width: number; className?: string; plain?: boolean }) {
  const t = useExtracted();
  const h = Math.round((width * 3) / 4);
  if (!src && plain) {
    return <span aria-hidden className={`flex-none rounded-lg bg-soft ${className ?? ""}`} style={{ width, height: h }} />;
  }
  if (!src) {
    return (
      <span
        role="img"
        aria-label={t("Chưa có ảnh {name}", { name: alt })}
        className={`im-no flex flex-none items-center justify-center rounded-lg ${className ?? ""}`}
        style={{ width, height: h }}
      >
        <Icon name="camera" size={Math.round(h * 0.45)} />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- ảnh đã cắt sẵn đúng cỡ ở máy chủ
  return <img src={src} alt={t("Ảnh {name}", { name: alt })} width={width} height={h} loading="lazy" className={`flex-none rounded-lg object-cover ${className ?? ""}`} style={{ width, height: h }} />;
}
