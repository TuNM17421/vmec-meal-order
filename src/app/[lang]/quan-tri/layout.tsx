import { StaffFrame } from "@/app/[lang]/_components/side-nav";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <StaffFrame>{children}</StaffFrame>;
}
