"use client";

import { useEffect } from "react";
import { useExtracted } from "next-intl";
import { Icon } from "./_components/icons";
import { StatusPage } from "./_components/status-page";

/** Lỗi bất ngờ khi tải màn: báo bằng tiếng Việt, cho thử lại, kèm mã để đối chiếu nhật ký máy chủ. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useExtracted();
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  useEffect(() => console.error(error), [error]);
  return (
    <StatusPage
      icon="warn"
      title={t("Màn này đang gặp lỗi")}
      action={
        <button type="button" onClick={() => retry()} className="btn btn-ghost min-h-12">
          <Icon name="refresh" size={20} />
          {t("Thử lại")}
        </button>
      }
    >
      <p>{t("Dữ liệu đã lưu không bị mất. Bấm Thử lại; nếu vẫn lỗi, báo quản trị hệ thống.")}</p>
      {digest && <p className="meta num mt-2">{t("Mã lỗi {code}", { code: digest })}</p>}
    </StatusPage>
  );
}
