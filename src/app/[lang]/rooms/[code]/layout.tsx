import { Suspense, type ReactNode } from "react";
import { LiveRefresh } from "@/app/[lang]/_components/live-refresh";

/** Mọi trang của người nhà tự tải lại khi điều dưỡng, PVP đổi phiếu của phòng hoặc bếp đổi thực đơn. */
export default function RoomLayout({ children, params }: { children: ReactNode; params: Promise<{ code: string }> }) {
  return (
    <>
      {children}
      <Suspense>
        <RoomLive params={params} />
      </Suspense>
    </>
  );
}

async function RoomLive({ params }: { params: Promise<{ code: string }> }) {
  const { code: ma } = await params;
  return <LiveRefresh src={`/rooms/${encodeURIComponent(ma)}/changes`} />;
}
