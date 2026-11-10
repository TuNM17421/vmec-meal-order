import { Icon } from "./icons";

/** Ảnh món khung 4:3; chưa có ảnh thì viền đứt và biểu tượng máy ảnh (bếp vẫn đăng được). */
export function DishPhoto({ src, alt, width, className }: { src: string | null; alt: string; width: number; className?: string }) {
  const h = Math.round((width * 3) / 4);
  if (!src) {
    return (
      <span
        role="img"
        aria-label={`Chưa có ảnh ${alt}`}
        className={`im-no flex flex-none items-center justify-center rounded-lg ${className ?? ""}`}
        style={{ width, height: h }}
      >
        <Icon name="camera" size={Math.round(h * 0.45)} />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- ảnh đã cắt sẵn đúng cỡ ở máy chủ
  return <img src={src} alt={`Ảnh ${alt}`} width={width} height={h} loading="lazy" className={`flex-none rounded-lg object-cover ${className ?? ""}`} style={{ width, height: h }} />;
}
