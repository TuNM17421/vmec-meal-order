"use client";

import { useState } from "react";
import { Stepper as Base } from "@/app/[lang]/_components/stepper";

/** Bản chạy thử của Stepper cho trang token (giữ số trong state của trang). */
export function Stepper() {
  const [n, setN] = useState(1);
  return <Base value={n} onChange={(v) => setN(Math.max(0, v))} lessLabel="Bớt" moreLabel="Thêm" />;
}
