import { Icon, type IconName } from "./icons";
import { deptTitle } from "@/app/[lang]/_components/dept";
import { useExtracted, useLocale } from "next-intl";


/** Tờ QR dán phòng, khổ A5 (AD02). Mã QR chỉ chứa đường dẫn tới phòng; vẫn phải nhập mã 4 số nên dán công khai được. */
export function QrSheet({ code, department, floor, svg }: { code: string; department: string; floor: number; svg: string }) {
  const t = useExtracted();
  const locale = useLocale();
  const steps: [IconName, string][] = [
    ["wifi", t("Kết nối Wi-Fi bệnh viện")],
    ["qr", t("Quét mã bằng camera điện thoại")],
    ["key", t("Nhập 4 số cuối mã người bệnh (PID). Chưa biết mã thì hỏi điều dưỡng")],
  ];
  return (
    <section className="flex h-[520px] w-[360px] flex-col items-center gap-3 rounded-md bg-surface px-7 py-6 text-center shadow-[0_6px_20px_rgba(28,42,56,.18)] print:h-[210mm] print:w-[148mm] print:break-after-page print:justify-center print:gap-5 print:rounded-none print:shadow-none">
      <span className="flex items-center gap-2 font-bold text-primary print:text-2xl">
        <Icon name="logo" />
        {t("Suất ăn tại phòng")}
      </span>
      <span className="num text-[56px] leading-[60px] font-bold print:text-[96px] print:leading-none">{code}</span>
      <span className="meta print:text-xl">
        {deptTitle({ name: department, floor }, locale)}
      </span>
      <span
        role="img"
        aria-label={t("Mã QR phòng {code}", { code })}
        className="block size-[176px] print:size-[90mm] [&>svg]:size-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <span className="text-base font-semibold print:text-2xl">{t("Quét để đặt suất ăn")}</span>
      <ol className="flex flex-col gap-1.5 text-left text-sm text-ink print:gap-3 print:text-xl">
        {steps.map(([icon, text], i) => (
          <li key={i} className="flex items-start gap-2">
            <Icon name={icon} size={18} className="mt-0.5 flex-none text-primary print:size-7" />
            <span>
              <b className="num">{i + 1}.</b> {text}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
