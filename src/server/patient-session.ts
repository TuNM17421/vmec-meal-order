import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { PATIENT_COOKIE, findPatientSession, type PatientContext } from "./patient";
import { secureCookies } from "./cookie";

/** Cookie chỉ gửi kèm các trang của đúng phòng này. */
export const patientPath = (qrToken: string) => `/phong/${qrToken}`;

export async function readPatientToken(): Promise<string | undefined> {
  return (await cookies()).get(PATIENT_COOKIE)?.value;
}

export async function currentPatient(qrToken: string): Promise<PatientContext | null> {
  return findPatientSession(db, { qrToken, token: await readPatientToken() });
}

/** Dùng ở mọi trang và mọi action của người nhà: phiên hết hiệu lực thì quay về màn nhập mã. */
export async function requirePatient(qrToken: string): Promise<PatientContext> {
  const p = await currentPatient(qrToken);
  if (!p) redirect(patientPath(qrToken));
  return p;
}

export async function setPatientCookie(qrToken: string, token: string, expiresAt: Date) {
  (await cookies()).set(PATIENT_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: patientPath(qrToken),
    expires: expiresAt,
  });
}
