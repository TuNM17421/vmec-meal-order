import { Icon } from "./icons";
import { deptTitle } from "@/app/_components/dept";

/** Tờ QR dán phòng, khổ A5 (AD02). Mã QR chỉ chứa đường dẫn tới phòng; vẫn phải nhập mã 4 số nên dán công khai được. */
export function QrSheet({ code, department, floor, svg }: { code: string; department: string; floor: number; svg: string }) {
  return (
    <section className="flex h-[510px] w-[360px] flex-col items-center gap-3.5 rounded-md bg-surface p-7 text-center shadow-[0_6px_20px_rgba(28,42,56,.18)] print:h-[210mm] print:w-[148mm] print:break-after-page print:justify-center print:gap-6 print:rounded-none print:shadow-none">
      <span className="flex items-center gap-2 font-bold text-primary print:text-2xl">
        <Icon name="logo" />
        Suất ăn tại phòng
      </span>
      <span className="num text-[56px] leading-[60px] font-bold print:text-[96px] print:leading-none">{code}</span>
      <span className="meta print:text-xl">
        {deptTitle({ name: department, floor })}
      </span>
      <span
        role="img"
        aria-label={`Mã QR phòng ${code}`}
        className="block size-[190px] print:size-[95mm] [&>svg]:size-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <span className="text-base font-semibold print:text-2xl">Quét để đặt suất ăn</span>
      <span className="flex items-center gap-1.5 text-sm text-muted print:text-lg">
        <Icon name="wifiOff" size={18} />
        Dùng Wi-Fi bệnh viện · hỏi điều dưỡng mã 4 số
      </span>
    </section>
  );
}
