"use client";

import { useEffect } from "react";
import { Icon } from "./_components/icons";
import { StatusPage } from "./_components/status-page";

/** Lỗi bất ngờ khi tải màn: báo bằng tiếng Việt, cho thử lại, kèm mã để đối chiếu nhật ký máy chủ. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  useEffect(() => console.error(error), [error]);
  return (
    <StatusPage
      icon="warn"
      title="Màn này đang gặp lỗi"
      action={
        <button type="button" onClick={() => retry()} className="btn btn-ghost min-h-12">
          <Icon name="refresh" size={20} />
          Thử lại
        </button>
      }
    >
      <p>Dữ liệu đã lưu không bị mất. Bấm Thử lại; nếu vẫn lỗi, báo quản trị hệ thống.</p>
      {digest && <p className="meta num mt-2">Mã lỗi {digest}</p>}
    </StatusPage>
  );
}
