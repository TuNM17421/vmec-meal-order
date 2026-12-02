import type { NextRequest } from "next/server";
import { db } from "@/server/db";
import { currentDevice } from "@/server/device-id";
import { SCOPE_RE, liveVersion } from "@/server/live";
import { currentStaff } from "@/server/session";

/** Id thay đổi mới nhất cho màn của nhân viên: GET /api/v1/changes?scopes=khoa:1,chung. Chỉ trả một con số. */
export async function GET(req: NextRequest) {
  if (!(await currentStaff())) return new Response(null, { status: 401 });
  const scopes = (req.nextUrl.searchParams.get("scopes") ?? "").split(",").filter((s) => SCOPE_RE.test(s)).slice(0, 4);
  if (!scopes.length) return new Response(null, { status: 400 });
  return Response.json({ v: await liveVersion(db, scopes, await currentDevice()) }, { headers: { "Cache-Control": "no-store" } });
}
